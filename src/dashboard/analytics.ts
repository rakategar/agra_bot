import { Contact, Order, db } from "../db";
import { getUnit } from "../knowledge/products";

/** Semua agregasi waktu memakai WIB (UTC+7), zona waktu operasional Riau. */
const WIB = 7 * 3600;
const DAY = 86_400_000;
const dayExpr = (col: string) => `date((${col} / 1000) + ${WIB}, 'unixepoch')`;

function startOfTodayWib(): number {
  const nowMs = Date.now();
  const wibMs = nowMs + WIB * 1000;
  return wibMs - (wibMs % DAY) - WIB * 1000;
}

const one = <T>(sql: string, ...params: (string | number | null)[]) =>
  db.prepare(sql).get(...params) as unknown as T;
const all = <T>(sql: string, ...params: (string | number | null)[]) =>
  db.prepare(sql).all(...params) as unknown as T[];

export const PAID_STATUSES = ["dp_lunas", "lunas", "selesai"];
export const OPEN_STATUSES = ["invoiced", "menunggu_verifikasi"];

export function overview() {
  const today = startOfTodayWib();
  const week = Date.now() - 7 * DAY;
  const n = (sql: string, ...p: (string | number)[]) => one<{ n: number | null }>(sql, ...p).n ?? 0;
  const inList = (list: string[]) => list.map((s) => `'${s}'`).join(",");

  const totalContacts = n("SELECT COUNT(*) n FROM contacts");
  const invoicedContacts = n(
    "SELECT COUNT(DISTINCT wa_id) n FROM orders WHERE invoice_no IS NOT NULL AND status != 'batal'"
  );
  const paidContacts = n(
    `SELECT COUNT(DISTINCT wa_id) n FROM orders WHERE status IN (${inList(PAID_STATUSES)})`
  );

  // Waktu respon bot: jeda pesan client -> balasan bot berikutnya (7 hari terakhir).
  const response = one<{ avg: number | null; cnt: number }>(
    `WITH seq AS (
       SELECT wa_id, source, created_at,
              LAG(source) OVER (PARTITION BY wa_id ORDER BY id) AS prev_source,
              LAG(created_at) OVER (PARTITION BY wa_id ORDER BY id) AS prev_at
       FROM messages WHERE created_at >= ?)
     SELECT AVG(created_at - prev_at) / 1000.0 AS avg, COUNT(*) AS cnt
     FROM seq WHERE source IN ('bot','admin') AND prev_source = 'client' AND created_at - prev_at < 3600000`,
    week
  );

  return {
    leads_total: totalContacts,
    leads_today: n("SELECT COUNT(*) n FROM contacts WHERE created_at >= ?", today),
    leads_7d: n("SELECT COUNT(*) n FROM contacts WHERE created_at >= ?", week),
    active_24h: n(
      "SELECT COUNT(DISTINCT wa_id) n FROM messages WHERE source='client' AND created_at >= ?",
      Date.now() - DAY
    ),
    msgs_in_today: n("SELECT COUNT(*) n FROM messages WHERE source='client' AND created_at >= ?", today),
    msgs_out_today: n(
      "SELECT COUNT(*) n FROM messages WHERE source IN ('bot','admin') AND created_at >= ?",
      today
    ),
    pipeline_value: n(`SELECT SUM(total) n FROM orders WHERE status IN (${inList(OPEN_STATUSES)})`),
    won_value: n(`SELECT SUM(total) n FROM orders WHERE status IN (${inList(PAID_STATUSES)})`),
    dp_received: n(`SELECT SUM(dp) n FROM orders WHERE status IN (${inList(PAID_STATUSES)})`),
    waiting_verification: n("SELECT COUNT(*) n FROM orders WHERE status = 'menunggu_verifikasi'"),
    invoices_open: n("SELECT COUNT(*) n FROM orders WHERE status = 'invoiced'"),
    bot_off: n("SELECT COUNT(*) n FROM contacts WHERE bot_enabled = 0"),
    conversion_invoice: totalContacts ? invoicedContacts / totalContacts : 0,
    conversion_paid: totalContacts ? paidContacts / totalContacts : 0,
    avg_response_sec: response.avg,
    response_samples: response.cnt,
    tokens_today: one<{ i: number | null; o: number | null }>(
      "SELECT SUM(input) i, SUM(output) o FROM llm_usage WHERE created_at >= ?",
      today
    ),
  };
}

/** Deret harian N hari terakhir (WIB), hari tanpa data tetap muncul dengan nilai 0. */
export function dailySeries(days = 30) {
  const since = startOfTodayWib() - (days - 1) * DAY;
  const toMap = (rows: { d: string; n: number }[]) => new Map(rows.map((r) => [r.d, r.n]));
  const leads = toMap(
    all(`SELECT ${dayExpr("created_at")} d, COUNT(*) n FROM contacts WHERE created_at >= ? GROUP BY d`, since)
  );
  const inbound = toMap(
    all(
      `SELECT ${dayExpr("created_at")} d, COUNT(*) n FROM messages WHERE source='client' AND created_at >= ? GROUP BY d`,
      since
    )
  );
  const outbound = toMap(
    all(
      `SELECT ${dayExpr("created_at")} d, COUNT(*) n FROM messages WHERE source IN ('bot','admin') AND created_at >= ? GROUP BY d`,
      since
    )
  );
  const invoices = toMap(
    all(
      `SELECT ${dayExpr("created_at")} d, COUNT(*) n FROM orders WHERE invoice_no IS NOT NULL AND created_at >= ? GROUP BY d`,
      since
    )
  );
  const tokens = toMap(
    all(
      `SELECT ${dayExpr("created_at")} d, SUM(input + output) n FROM llm_usage WHERE created_at >= ? GROUP BY d`,
      since
    )
  );
  const out = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(since + i * DAY + WIB * 1000).toISOString().slice(0, 10);
    out.push({
      date: d,
      leads: leads.get(d) ?? 0,
      inbound: inbound.get(d) ?? 0,
      outbound: outbound.get(d) ?? 0,
      invoices: invoices.get(d) ?? 0,
      tokens: tokens.get(d) ?? 0,
    });
  }
  return out;
}

/** Corong penjualan: dari chat masuk sampai DP dibayar. */
export function funnel() {
  const n = (sql: string) => one<{ n: number }>(sql).n ?? 0;
  return [
    { step: "Chat masuk", n: n("SELECT COUNT(*) n FROM contacts") },
    {
      step: "Data terkumpul",
      n: n(`SELECT COUNT(*) n FROM contacts c WHERE c.nama IS NOT NULL OR c.lokasi IS NOT NULL
            OR EXISTS (SELECT 1 FROM orders o WHERE o.wa_id = c.wa_id AND o.luas_ha IS NOT NULL)`),
    },
    {
      step: "Estimasi (unit + luas)",
      n: n("SELECT COUNT(DISTINCT wa_id) n FROM orders WHERE unit_key IS NOT NULL AND luas_ha IS NOT NULL"),
    },
    { step: "Invoice terkirim", n: n("SELECT COUNT(DISTINCT wa_id) n FROM orders WHERE invoice_no IS NOT NULL") },
    {
      step: "DP dibayar",
      n: n(`SELECT COUNT(DISTINCT wa_id) n FROM orders WHERE status IN ('dp_lunas','lunas','selesai')`),
    },
  ];
}

/** Pesan client per hari-dalam-minggu x jam (WIB), 30 hari terakhir - kapan admin harus siaga. */
export function heatmap() {
  const rows = all<{ dow: string; h: string; n: number }>(
    `SELECT strftime('%w', (created_at/1000) + ${WIB}, 'unixepoch') dow,
            strftime('%H', (created_at/1000) + ${WIB}, 'unixepoch') h, COUNT(*) n
     FROM messages WHERE source='client' AND created_at >= ? GROUP BY dow, h`,
    Date.now() - 30 * DAY
  );
  return rows.map((r) => ({ dow: Number(r.dow), hour: Number(r.h), n: r.n }));
}

export function productDemand() {
  return all<{ unit_key: string; orders: number; ha: number | null; value: number | null; paid: number | null }>(
    `SELECT unit_key, COUNT(*) orders, SUM(luas_ha) ha,
            SUM(CASE WHEN invoice_no IS NOT NULL THEN total ELSE 0 END) value,
            SUM(CASE WHEN status IN ('dp_lunas','lunas','selesai') THEN total ELSE 0 END) paid
     FROM orders WHERE unit_key IS NOT NULL GROUP BY unit_key ORDER BY orders DESC`
  ).map((row) => ({ ...row, name: getUnit(row.unit_key)?.name ?? row.unit_key }));
}

export function topLocations(limit = 8) {
  return all<{ lokasi: string; n: number }>(
    `SELECT TRIM(lokasi) lokasi, COUNT(*) n FROM contacts WHERE lokasi IS NOT NULL AND TRIM(lokasi) != ''
     GROUP BY LOWER(TRIM(lokasi)) ORDER BY n DESC LIMIT ?`,
    limit
  );
}

export function usageSummary() {
  return all<{ kind: string; calls: number; input: number; output: number }>(
    `SELECT kind, COUNT(*) calls, SUM(input) input, SUM(output) output FROM llm_usage
     WHERE created_at >= ? GROUP BY kind ORDER BY calls DESC`,
    Date.now() - 30 * DAY
  );
}

// ---------------------------------------------------------------- lead scoring

export interface LeadScore {
  score: number;
  label: "hot" | "warm" | "cold" | "closed";
  reasons: string[];
}

export function scoreLead(contact: Contact, order: Order | undefined, messageCount: number): LeadScore {
  const reasons: string[] = [];
  let score = 0;
  const add = (points: number, reason: string) => {
    score += points;
    reasons.push(`${points > 0 ? "+" : ""}${points} ${reason}`);
  };
  if (contact.nama) add(10, "nama diketahui");
  if (contact.lokasi) add(15, "lokasi lahan diketahui");
  if (order?.luas_ha) add(20, `luas ${order.luas_ha} ha`);
  if (order?.luas_ha && order.luas_ha >= 100) add(10, "lahan besar (>=100 ha)");
  if (order?.unit_key) add(10, "sudah pilih unit");
  if (order?.jadwal) add(10, "ada rencana jadwal");
  if (order?.invoice_no) add(15, "invoice terkirim");
  if (order?.status === "menunggu_verifikasi") add(10, "kirim bukti transfer");
  if (messageCount >= 6) add(5, "aktif mengobrol");

  const last = contact.last_inbound_at ?? contact.created_at;
  const idleDays = (Date.now() - last) / DAY;
  if (idleDays <= 1) add(5, "chat < 24 jam");
  else if (idleDays > 14) add(-25, "tidak aktif > 14 hari");
  else if (idleDays > 7) add(-15, "tidak aktif > 7 hari");

  score = Math.max(0, Math.min(100, score));
  const closed =
    contact.stage === "batal" || (order && PAID_STATUSES.includes(order.status)) || contact.stage === "dibayar";
  const label: LeadScore["label"] = closed ? "closed" : score >= 55 ? "hot" : score >= 25 ? "warm" : "cold";
  return { score, label, reasons };
}

export interface LeadRow extends Contact {
  order: Order | null;
  message_count: number;
  last_message: string | null;
  last_message_at: number | null;
  last_message_source: string | null;
  unread: number;
  lead: LeadScore;
}

export function leads(): LeadRow[] {
  const contacts = all<
    Contact & {
      message_count: number;
      last_message: string | null;
      last_message_at: number | null;
      last_message_source: string | null;
      unread: number;
    }
  >(
    `SELECT c.*,
       (SELECT COUNT(*) FROM messages m WHERE m.wa_id = c.wa_id) message_count,
       (SELECT body FROM messages m WHERE m.wa_id = c.wa_id ORDER BY id DESC LIMIT 1) last_message,
       (SELECT created_at FROM messages m WHERE m.wa_id = c.wa_id ORDER BY id DESC LIMIT 1) last_message_at,
       (SELECT source FROM messages m WHERE m.wa_id = c.wa_id ORDER BY id DESC LIMIT 1) last_message_source,
       (SELECT COUNT(*) FROM messages m WHERE m.wa_id = c.wa_id AND m.source = 'client'
          AND m.created_at > COALESCE(c.dash_seen_at, 0)) unread
     FROM contacts c
     ORDER BY COALESCE(last_message_at, c.created_at) DESC`
  );
  const latest = new Map<string, Order>();
  for (const order of all<Order>("SELECT * FROM orders ORDER BY id")) latest.set(order.wa_id, order);
  return contacts.map((contact) => {
    const order = latest.get(contact.wa_id) ?? null;
    return { ...contact, order, lead: scoreLead(contact, order ?? undefined, contact.message_count) };
  });
}
