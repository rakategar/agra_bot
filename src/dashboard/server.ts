import crypto from "crypto";
import fs from "fs";
import http from "http";
import path from "path";
import { ASSET_DIR, CONFIG, DATA_DIR, ROOT, formatRupiah } from "../config";
import {
  Contact,
  Order,
  addMessage,
  db,
  getContact,
  now,
  updateContact,
  updateOrder,
} from "../db";
import { BusEvent, bus } from "../events";
import { log } from "../log";
import { Messenger } from "../messenger";
import { getSystemPrompt } from "../ai/persona";
import { complete } from "../ai/brain";
import { getPricelistImage } from "../doc/pricelist";
import { confirmPayment } from "../flow/admin";
import { sendAsHuman } from "../flow/inbound";
import { Unit, allUnits, deleteUnit, getUnit, saveUnit } from "../knowledge/products";
import { DEFAULT_FAQ, Settings, getSettings, saveSettings } from "../settings";
import { waStatus } from "../wa-status";
import {
  dailySeries,
  funnel,
  heatmap,
  leads,
  overview,
  productDemand,
  scoreLead,
  topLocations,
  usageSummary,
} from "./analytics";
import { qrSvg } from "./qr";
import { ignoreSender, purgeConversation } from "../flow/screen";

/**
 * Dashboard admin: server HTTP bawaan Node (tanpa dependency tambahan),
 * berjalan di proses yang sama dengan bot supaya bisa membalas chat lewat
 * sesi WhatsApp yang aktif dan menyiarkan pesan masuk secara realtime (SSE).
 */

const PUBLIC_DIR = path.join(__dirname, "public");
const PRODUCT_PHOTO_DIR = path.join(DATA_DIR, "products");
const SESSION_TTL_MS = 7 * 86_400_000;
const COOKIE = "mdash";
const MAX_BODY = 12 * 1024 * 1024;

export interface DashboardOptions {
  messenger: Messenger;
  /** Ubah wa_id tersimpan jadi chat ID yang bisa dikirimi (resolusi @lid). */
  resolveChatId?: (waId: string) => Promise<string>;
}

// ------------------------------------------------------------------ auth

function loadSecret(): string {
  if (process.env.DASHBOARD_SECRET) return process.env.DASHBOARD_SECRET;
  const file = path.join(DATA_DIR, ".dashboard_secret");
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    const secret = crypto.randomBytes(32).toString("hex");
    fs.writeFileSync(file, secret, { mode: 0o600 });
    return secret;
  }
}

const SECRET = loadSecret();
const USER = process.env.DASHBOARD_USER ?? "admin";
const PASSWORD = process.env.DASHBOARD_PASSWORD ?? "";

const sign = (payload: string) => crypto.createHmac("sha256", SECRET).update(payload).digest("base64url");

function makeSession(user: string): string {
  const payload = Buffer.from(JSON.stringify({ u: user, exp: Date.now() + SESSION_TTL_MS })).toString(
    "base64url"
  );
  return `${payload}.${sign(payload)}`;
}

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function readSession(req: http.IncomingMessage): string | null {
  const cookie = req.headers.cookie ?? "";
  const match = cookie.split(/;\s*/).find((part) => part.startsWith(`${COOKIE}=`));
  if (!match) return null;
  const [payload, signature] = match.slice(COOKIE.length + 1).split(".");
  if (!payload || !signature || !safeEqual(sign(payload), signature)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as { u: string; exp: number };
    return data.exp > Date.now() ? data.u : null;
  } catch {
    return null;
  }
}

const failedLogins = new Map<string, { count: number; until: number }>();

function clientIp(req: http.IncomingMessage): string {
  return req.socket.remoteAddress ?? "?";
}

// ------------------------------------------------------------------ http helpers

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "same-origin",
};

function sendJson(res: http.ServerResponse, status: number, data: unknown, headers: Record<string, string> = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...SECURITY_HEADERS,
    ...headers,
  });
  res.end(body);
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".ico": "image/x-icon",
};

function sendFile(res: http.ServerResponse, file: string, cache = "no-cache", download?: string) {
  fs.stat(file, (error, stat) => {
    if (error || !stat.isFile()) {
      sendJson(res, 404, { error: "File tidak ditemukan" });
      return;
    }
    const headers: Record<string, string> = {
      "Content-Type": MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream",
      "Content-Length": String(stat.size),
      "Cache-Control": cache,
      ...SECURITY_HEADERS,
    };
    if (download) headers["Content-Disposition"] = `inline; filename="${download.replace(/"/g, "")}"`;
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  });
}

async function readBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, "Data terlalu besar (maks 12 MB)");
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Format JSON tidak valid");
  }
}

/** Hanya file di dalam folder data/ atau assets/ yang boleh diunduh dari dashboard. */
function allowedFile(file: string | null | undefined): string | null {
  if (!file) return null;
  const abs = path.resolve(ROOT, file);
  for (const base of [DATA_DIR, ASSET_DIR]) {
    const rel = path.relative(base, abs);
    if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
      if (rel.includes("wwebjs") || path.basename(abs).startsWith(".") || abs.endsWith(".db")) return null;
      return abs;
    }
  }
  return null;
}

const fileUrl = (file: string | null | undefined) =>
  file && allowedFile(file) ? `/api/file?p=${encodeURIComponent(path.relative(ROOT, file))}` : null;

// ------------------------------------------------------------------ serializers

const phoneOf = (contact: Contact) => contact.phone ?? contact.wa_id.replace(/@.*$/, "");

function orderView(order: Order | null | undefined) {
  if (!order) return null;
  return {
    ...order,
    unit_name: getUnit(order.unit_key)?.name ?? order.unit_key,
    invoice_url: fileUrl(order.invoice_path),
    proof_url: fileUrl(order.proof_path),
    receipt_url: fileUrl(order.receipt_path),
  };
}

function unitView(unit: Unit) {
  return {
    ...unit,
    photo_url: fileUrl(unit.photo),
    photo: unit.photo ? path.relative(ROOT, unit.photo) : "",
  };
}

function parseSummary(text: string | null | undefined) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { ringkasan: text };
  }
}

// ------------------------------------------------------------------ lead AI analysis

const ANALYSIS_SYSTEM = `Kamu analis penjualan untuk perusahaan jasa sewa drone sprayer perkebunan sawit.
Baca percakapan WhatsApp antara calon client dan admin, lalu berikan analisa singkat dalam bahasa Indonesia.
Balas HANYA dengan JSON valid tanpa teks lain, format:
{"ringkasan": "...", "kebutuhan": "...", "minat": "tinggi|sedang|rendah", "hambatan": "...", "langkah_berikut": "...", "saran_pesan": "...", "potensi_nilai": "..."}
- ringkasan: 1-2 kalimat inti percakapan.
- kebutuhan: lahan, lokasi, luas, jenis pekerjaan yang diketahui.
- hambatan: keberatan/ragu client (harga, jadwal, belum respon, dll) atau "-".
- langkah_berikut: tindakan konkret untuk tim sales agar closing.
- saran_pesan: draf pesan WhatsApp singkat (maks 2 kalimat, tanpa emoji) yang bisa dikirim admin sekarang.
- potensi_nilai: perkiraan nilai order kalau bisa dihitung, atau "-".`;

async function analyzeLead(waId: string) {
  const contact = getContact(waId);
  if (!contact) throw new HttpError(404, "Kontak tidak ditemukan");
  const messages = db
    .prepare("SELECT source, body, created_at FROM messages WHERE wa_id = ? ORDER BY id DESC LIMIT 60")
    .all(waId) as { source: string; body: string; created_at: number }[];
  if (messages.length === 0) throw new HttpError(400, "Belum ada percakapan untuk dianalisa");
  const order = db.prepare("SELECT * FROM orders WHERE wa_id = ? ORDER BY id DESC LIMIT 1").get(waId) as
    | Order
    | undefined;
  const transcript = messages
    .reverse()
    .map((m) => `${m.source === "client" ? "CLIENT" : m.source === "system" ? "SISTEM" : "ADMIN"}: ${m.body}`)
    .join("\n");
  const prompt = `Data client: ${JSON.stringify({
    nama: contact.nama ?? contact.push_name,
    perusahaan: contact.perusahaan,
    lokasi: contact.lokasi,
    stage: contact.stage,
    order: order
      ? {
          unit: getUnit(order.unit_key)?.name ?? order.unit_key,
          luas_ha: order.luas_ha,
          total: order.total ? formatRupiah(order.total) : null,
          jadwal: order.jadwal,
          status: order.status,
        }
      : null,
    terakhir_chat_client: contact.last_inbound_at ? new Date(contact.last_inbound_at).toISOString() : null,
    sekarang: new Date().toISOString(),
  })}\n\nPercakapan:\n${transcript}`;
  const raw = await complete(ANALYSIS_SYSTEM, prompt, 700);
  const jsonText = raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1);
  let summary: Record<string, unknown>;
  try {
    summary = JSON.parse(jsonText);
  } catch {
    summary = { ringkasan: raw };
  }
  updateContact(waId, { ai_summary: JSON.stringify(summary), ai_summary_at: now() });
  return summary;
}

// ------------------------------------------------------------------ routes

type Handler = (ctx: {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  params: string[];
  query: URLSearchParams;
  body: () => Promise<Record<string, unknown>>;
  opts: DashboardOptions;
}) => Promise<unknown> | unknown;

const routes: { method: string; pattern: RegExp; handler: Handler }[] = [];
const route = (method: string, pattern: string, handler: Handler) =>
  routes.push({ method, pattern: new RegExp(`^${pattern}$`), handler });

const str = (value: unknown, max = 5000) =>
  value === undefined || value === null ? undefined : String(value).slice(0, max);

route("GET", "/api/status", () => {
  const settings = getSettings();
  return {
    wa: { state: waStatus.state, hasQr: Boolean(waStatus.qr), readyAt: waStatus.readyAt, me: waStatus.me },
    model: CONFIG.model,
    provider: CONFIG.baseUrl || "anthropic",
    botEnabled: settings.bot.globalEnabled,
    uptimeSec: Math.round(process.uptime()),
    memoryMb: Math.round(process.memoryUsage().rss / 1048576),
    adminNumber: CONFIG.adminNumber,
  };
});

route("GET", "/api/wa/qr\\.svg", ({ res }) => {
  if (!waStatus.qr) throw new HttpError(404, "Tidak ada QR - WhatsApp sudah tertaut");
  res.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "no-store", ...SECURITY_HEADERS });
  res.end(qrSvg(waStatus.qr));
  return undefined;
});

route("GET", "/api/overview", () => ({
  kpi: overview(),
  series: dailySeries(30),
  funnel: funnel(),
}));

route("GET", "/api/stats", ({ query }) => {
  const days = Math.min(90, Math.max(7, Number(query.get("days") ?? 30)));
  return {
    series: dailySeries(days),
    funnel: funnel(),
    heatmap: heatmap(),
    products: productDemand(),
    locations: topLocations(),
    usage: usageSummary(),
    kpi: overview(),
  };
});

route("GET", "/api/leads", () =>
  leads().map((lead) => ({
    ...lead,
    phone_display: phoneOf(lead),
    order: orderView(lead.order),
    ai_summary: parseSummary(lead.ai_summary),
  }))
);

route("GET", "/api/leads\\.csv", ({ res }) => {
  const header = [
    "nama",
    "nomor",
    "perusahaan",
    "lokasi",
    "stage",
    "skor",
    "label",
    "unit",
    "luas_ha",
    "nilai",
    "status_order",
    "invoice",
    "jadwal",
    "chat_terakhir",
    "dibuat",
  ];
  const esc = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
  const iso = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString() : "");
  const lines = leads().map((lead) =>
    [
      lead.nama ?? lead.push_name,
      phoneOf(lead),
      lead.perusahaan,
      lead.lokasi,
      lead.stage,
      lead.lead.score,
      lead.lead.label,
      lead.order ? getUnit(lead.order.unit_key)?.name ?? lead.order.unit_key : "",
      lead.order?.luas_ha,
      lead.order?.total,
      lead.order?.status,
      lead.order?.invoice_no,
      lead.order?.jadwal,
      iso(lead.last_message_at),
      iso(lead.created_at),
    ]
      .map(esc)
      .join(",")
  );
  res.writeHead(200, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="lead-moratano-${new Date().toISOString().slice(0, 10)}.csv"`,
    ...SECURITY_HEADERS,
  });
  res.end("﻿" + [header.join(","), ...lines].join("\n"));
  return undefined;
});

route("GET", "/api/conversations/([^/]+)", ({ params, query }) => {
  const waId = decodeURIComponent(params[0]);
  const contact = getContact(waId);
  if (!contact) throw new HttpError(404, "Kontak tidak ditemukan");
  const before = Number(query.get("before") ?? 0) || Number.MAX_SAFE_INTEGER;
  const messages = (
    db
      .prepare("SELECT id, role, source, body, created_at FROM messages WHERE wa_id = ? AND id < ? ORDER BY id DESC LIMIT 150")
      .all(waId, before) as unknown[]
  ).reverse();
  const orders = (db.prepare("SELECT * FROM orders WHERE wa_id = ? ORDER BY id DESC").all(waId) as unknown as Order[]).map(
    orderView
  );
  const count = (db.prepare("SELECT COUNT(*) n FROM messages WHERE wa_id = ?").get(waId) as { n: number }).n;
  return {
    contact: { ...contact, phone_display: phoneOf(contact), ai_summary: parseSummary(contact.ai_summary) },
    lead: scoreLead(contact, orders[0] ? (orders[0] as Order) : undefined, count),
    orders,
    messages,
  };
});

route("POST", "/api/conversations/([^/]+)/seen", ({ params }) => {
  const waId = decodeURIComponent(params[0]);
  updateContact(waId, { dash_seen_at: now() });
  return { ok: true };
});

route("POST", "/api/conversations/([^/]+)/send", async ({ params, body, opts }) => {
  const waId = decodeURIComponent(params[0]);
  if (!getContact(waId)) throw new HttpError(404, "Kontak tidak ditemukan");
  const data = await body();
  const text = str(data.text, 4000)?.trim();
  if (!text) throw new HttpError(400, "Pesan kosong");
  if (waStatus.state !== "siap") throw new HttpError(409, "WhatsApp belum tersambung");
  if (data.takeover) updateContact(waId, { bot_enabled: 0 });
  const chatId = opts.resolveChatId ? await opts.resolveChatId(waId) : waId;
  await opts.messenger.sendText(chatId, text);
  addMessage(waId, "assistant", text, "admin");
  updateContact(waId, { last_outbound_at: now(), dash_seen_at: now() });
  return { ok: true };
});

route("POST", "/api/conversations/([^/]+)/action", async ({ params, body, opts }) => {
  const waId = decodeURIComponent(params[0]);
  if (!getContact(waId)) throw new HttpError(404, "Kontak tidak ditemukan");
  if (waStatus.state !== "siap") throw new HttpError(409, "WhatsApp belum tersambung");
  const data = await body();
  const chatId = opts.resolveChatId ? await opts.resolveChatId(waId) : waId;
  if (data.action === "pricelist") {
    const image = await getPricelistImage();
    await opts.messenger.sendImage(chatId, image, "Daftar harga sewa drone - harga sudah termasuk operator.");
    addMessage(waId, "assistant", "(admin mengirim gambar pricelist)", "system");
  } else if (data.action === "photo") {
    const unit = getUnit(str(data.unit));
    if (!unit || !unit.photo) throw new HttpError(400, "Unit atau fotonya tidak ditemukan");
    await opts.messenger.sendImage(chatId, unit.photo, unit.photoCaption);
    addMessage(waId, "assistant", `(admin mengirim foto unit: ${unit.key})`, "system");
  } else {
    throw new HttpError(400, "Aksi tidak dikenal");
  }
  updateContact(waId, { last_outbound_at: now() });
  return { ok: true };
});

route("PATCH", "/api/contacts/([^/]+)", async ({ params, body }) => {
  const waId = decodeURIComponent(params[0]);
  if (!getContact(waId)) throw new HttpError(404, "Kontak tidak ditemukan");
  const data = await body();
  const patch: Record<string, unknown> = {};
  for (const key of ["nama", "perusahaan", "lokasi", "notes", "stage"]) {
    if (key in data) patch[key] = str(data[key], 2000)?.trim() || (key === "stage" ? "baru" : null);
  }
  if ("bot_enabled" in data) patch.bot_enabled = data.bot_enabled ? 1 : 0;
  if ("followup_sent" in data) patch.followup_sent = data.followup_sent ? 1 : 0;
  updateContact(waId, patch);
  return getContact(waId);
});

route("DELETE", "/api/conversations/([^/]+)", async ({ params, body }) => {
  const waId = decodeURIComponent(params[0]);
  const data = await body();
  if (data.confirm !== "HAPUS") throw new HttpError(400, "Konfirmasi tidak valid");
  if (data.ignore) ignoreSender(waId, "dihapus admin");
  return { ok: true, ...purgeConversation(waId) };
});

route("POST", "/api/contacts/([^/]+)/analyze", async ({ params }) => analyzeLead(decodeURIComponent(params[0])));

route("GET", "/api/orders", () => {
  const rows = db
    .prepare(
      `SELECT o.*, c.nama, c.push_name, c.perusahaan, c.lokasi, c.phone FROM orders o
       LEFT JOIN contacts c ON c.wa_id = o.wa_id ORDER BY o.id DESC LIMIT 500`
    )
    .all() as unknown as (Order & { nama: string | null; push_name: string | null; phone: string | null })[];
  return rows.map((row) => ({ ...orderView(row), client: row.nama ?? row.push_name ?? phoneOfRow(row) }));
});

const phoneOfRow = (row: { phone: string | null; wa_id: string }) => row.phone ?? row.wa_id.replace(/@.*$/, "");

const ORDER_STATUSES = ["draft", "invoiced", "menunggu_verifikasi", "dp_lunas", "lunas", "selesai", "batal"];

route("PATCH", "/api/orders/(\\d+)", async ({ params, body }) => {
  const id = Number(params[0]);
  const data = await body();
  const patch: Partial<Order> = {};
  if (data.status !== undefined) {
    if (!ORDER_STATUSES.includes(String(data.status))) throw new HttpError(400, "Status tidak valid");
    patch.status = String(data.status);
  }
  if (data.jadwal !== undefined) patch.jadwal = str(data.jadwal, 200) ?? null;
  const order = updateOrder(id, patch);
  if (!order) throw new HttpError(404, "Order tidak ditemukan");
  const stageFor: Record<string, string> = { lunas: "lunas", selesai: "lunas", batal: "batal", dp_lunas: "dibayar" };
  if (patch.status && stageFor[patch.status]) updateContact(order.wa_id, { stage: stageFor[patch.status] });
  return orderView(order);
});

route("POST", "/api/orders/(\\d+)/confirm", async ({ params, opts }) => {
  const order = db.prepare("SELECT * FROM orders WHERE id = ?").get(Number(params[0])) as unknown as Order | undefined;
  if (!order) throw new HttpError(404, "Order tidak ditemukan");
  if (!order.invoice_no) throw new HttpError(400, "Order belum punya invoice");
  if (waStatus.state !== "siap") throw new HttpError(409, "WhatsApp belum tersambung");
  const chatId = opts.resolveChatId ? await opts.resolveChatId(order.wa_id) : order.wa_id;
  // confirmPayment mengirim ke order.wa_id; untuk ID @lid kirim lewat ID hasil resolusi.
  const messenger: Messenger =
    chatId === order.wa_id
      ? opts.messenger
      : {
          ...opts.messenger,
          sendText: (id, text) => opts.messenger.sendText(id === order.wa_id ? chatId : id, text),
          sendDocument: (id, file, caption) =>
            opts.messenger.sendDocument(id === order.wa_id ? chatId : id, file, caption),
          typing: opts.messenger.typing
            ? (id, ms) => opts.messenger.typing!(id === order.wa_id ? chatId : id, ms)
            : undefined,
        };
  await confirmPayment(order, messenger);
  return orderView(db.prepare("SELECT * FROM orders WHERE id = ?").get(order.id) as unknown as Order);
});

route("GET", "/api/products", () => allUnits().map(unitView));

function savePhoto(key: string, dataUrl: string): string {
  const match = /^data:image\/(png|jpe?g|webp);base64,(.+)$/i.exec(dataUrl);
  if (!match) throw new HttpError(400, "Foto harus PNG, JPG, atau WEBP");
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.length > 8 * 1024 * 1024) throw new HttpError(413, "Foto maksimal 8 MB");
  fs.mkdirSync(PRODUCT_PHOTO_DIR, { recursive: true });
  const ext = match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
  const file = path.join(PRODUCT_PHOTO_DIR, `${key}-${Date.now()}.${ext}`);
  fs.writeFileSync(file, buffer);
  return file;
}

async function upsertProduct(key: string, data: Record<string, unknown>, isNew: boolean) {
  if (!/^[a-z0-9][a-z0-9_-]{0,23}$/.test(key)) {
    throw new HttpError(400, "Kode unit hanya huruf kecil, angka, - atau _ (maks 24 karakter)");
  }
  const existing = getUnit(key);
  if (isNew && existing) throw new HttpError(409, "Kode unit sudah dipakai");
  if (!isNew && !existing) throw new HttpError(404, "Unit tidak ditemukan");
  const name = str(data.name, 120)?.trim();
  if (!name) throw new HttpError(400, "Nama unit wajib diisi");
  const price = Number(data.pricePerHectare);
  const stock = Number(data.stock);
  if (!Number.isFinite(price) || price < 0) throw new HttpError(400, "Harga tidak valid");
  if (!Number.isFinite(stock) || stock < 0) throw new HttpError(400, "Stok tidak valid");

  const specsInput = (data.specs ?? {}) as Record<string, unknown>;
  const specs: Record<string, string> = {};
  for (const [k, v] of Object.entries(specsInput)) {
    const kk = k.trim().slice(0, 80);
    const vv = String(v ?? "").trim().slice(0, 300);
    if (kk && vv) specs[kk] = vv;
  }
  const aliases = (Array.isArray(data.aliases) ? data.aliases : String(data.aliases ?? "").split(","))
    .map((a) => String(a).trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 20);

  let photo = existing?.photo ?? "";
  if (typeof data.photoData === "string" && data.photoData) photo = savePhoto(key, data.photoData);

  return unitView(
    saveUnit({
      key,
      name,
      aliases,
      stock: Math.round(stock),
      pricePerHectare: Math.round(price),
      photo,
      photoCaption: str(data.photoCaption, 500) ?? existing?.photoCaption ?? "",
      headline: str(data.headline, 1000) ?? existing?.headline ?? "",
      specs,
      bestFor: str(data.bestFor, 500) ?? existing?.bestFor ?? "",
      active: data.active === undefined ? existing?.active ?? true : Boolean(data.active),
      sort: Number.isFinite(Number(data.sort)) ? Number(data.sort) : existing?.sort ?? 99,
    })
  );
}

route("POST", "/api/products", async ({ body }) => {
  const data = await body();
  return upsertProduct(String(data.key ?? "").trim().toLowerCase(), data, true);
});

route("PUT", "/api/products/([^/]+)", async ({ params, body }) =>
  upsertProduct(decodeURIComponent(params[0]), await body(), false)
);

route("PATCH", "/api/products/([^/]+)/stock", async ({ params, body }) => {
  const unit = getUnit(decodeURIComponent(params[0]));
  if (!unit) throw new HttpError(404, "Unit tidak ditemukan");
  const data = await body();
  const stock = Number(data.stock);
  if (!Number.isFinite(stock) || stock < 0) throw new HttpError(400, "Stok tidak valid");
  return unitView(saveUnit({ ...unit, stock: Math.round(stock) }));
});

route("DELETE", "/api/products/([^/]+)", ({ params }) => {
  const key = decodeURIComponent(params[0]);
  if (!getUnit(key)) throw new HttpError(404, "Unit tidak ditemukan");
  deleteUnit(key);
  return { ok: true };
});

route("GET", "/api/settings", () => ({ settings: getSettings(), defaultFaq: DEFAULT_FAQ }));

const SETTING_SECTIONS: (keyof Settings)[] = ["persona", "company", "terms", "ai", "bot"];

route("PUT", "/api/settings/([a-z]+)", async ({ params, body }) => {
  const section = params[0] as keyof Settings;
  if (!SETTING_SECTIONS.includes(section)) throw new HttpError(400, "Bagian pengaturan tidak dikenal");
  const data = await body();
  const current = getSettings()[section] as unknown as Record<string, unknown>;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (!(key in current)) continue;
    const base = current[key];
    if (typeof base === "number") {
      const num = Number(value);
      if (!Number.isFinite(num) || num < 0) throw new HttpError(400, `Nilai ${key} tidak valid`);
      clean[key] = num;
    } else if (typeof base === "boolean") {
      clean[key] = Boolean(value);
    } else if (base && typeof base === "object") {
      const nested: Record<string, string> = {};
      for (const [k, v] of Object.entries((value ?? {}) as Record<string, unknown>)) {
        if (k in (base as Record<string, unknown>)) nested[k] = String(v ?? "").slice(0, 300);
      }
      clean[key] = { ...(base as Record<string, unknown>), ...nested };
    } else {
      clean[key] = String(value ?? "").slice(0, 20000);
    }
  }
  if (section === "bot") {
    if (clean.debounceSeconds !== undefined && (clean.debounceSeconds as number) > 120)
      throw new HttpError(400, "Jeda balas maksimal 120 detik");
  }
  return saveSettings(section, clean as never);
});

route("GET", "/api/prompt", () => ({ prompt: getSystemPrompt() }));

route("GET", "/api/pricelist\\.png", async ({ res }) => {
  const file = await getPricelistImage();
  sendFile(res, file, "no-store");
  return undefined;
});

route("GET", "/api/file", ({ res, query }) => {
  const file = allowedFile(query.get("p"));
  if (!file) throw new HttpError(403, "Akses file ditolak");
  sendFile(res, file, "private, max-age=300", path.basename(file));
  return undefined;
});

route("GET", "/api/logs", ({ query }) => {
  const lines = Math.min(1000, Number(query.get("n") ?? 200));
  const file = path.join(DATA_DIR, "bot.log");
  try {
    const stat = fs.statSync(file);
    const size = Math.min(stat.size, 400_000);
    const fd = fs.openSync(file, "r");
    const buffer = Buffer.alloc(size);
    fs.readSync(fd, buffer, 0, size, stat.size - size);
    fs.closeSync(fd);
    return { lines: buffer.toString("utf8").split("\n").filter(Boolean).slice(-lines) };
  } catch {
    return { lines: [] };
  }
});

// ------------------------------------------------------------------ SSE

const streams = new Set<http.ServerResponse>();

bus.on("event", (event: BusEvent) => {
  if (streams.size === 0) return;
  const payload = `data: ${JSON.stringify(event)}\n\n`;
  for (const res of streams) res.write(payload);
});

setInterval(() => {
  for (const res of streams) res.write(": ping\n\n");
}, 25_000).unref();

// ------------------------------------------------------------------ server

export function startDashboard(opts: DashboardOptions): http.Server | null {
  const port = Number(process.env.DASHBOARD_PORT ?? 8088);
  const host = process.env.DASHBOARD_HOST ?? "0.0.0.0";
  if (!PASSWORD) {
    log("[dashboard] DASHBOARD_PASSWORD belum diisi di .env - dashboard tidak dijalankan.");
    return null;
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const pathname = url.pathname;
    try {
      // ---- static
      if (req.method === "GET" && !pathname.startsWith("/api/")) {
        const name = pathname === "/" ? "index.html" : pathname.slice(1);
        if (!/^[a-z0-9._-]+$/i.test(name)) throw new HttpError(404, "Tidak ditemukan");
        sendFile(res, path.join(PUBLIC_DIR, name), name === "logo.png" ? "public, max-age=86400" : "no-cache");
        return;
      }

      // ---- auth endpoints
      if (pathname === "/api/login" && req.method === "POST") {
        const ip = clientIp(req);
        const lock = failedLogins.get(ip);
        if (lock && lock.until > Date.now() && lock.count >= 5) {
          throw new HttpError(429, "Terlalu banyak percobaan. Coba lagi 15 menit lagi.");
        }
        const data = await readBody(req);
        const ok = safeEqual(String(data.username ?? ""), USER) && safeEqual(String(data.password ?? ""), PASSWORD);
        if (!ok) {
          const entry = lock && lock.until > Date.now() ? lock : { count: 0, until: Date.now() + 15 * 60_000 };
          entry.count++;
          failedLogins.set(ip, entry);
          log(`[dashboard] login gagal dari ${ip}`);
          throw new HttpError(401, "Username atau password salah");
        }
        failedLogins.delete(ip);
        log(`[dashboard] login berhasil dari ${ip}`);
        sendJson(res, 200, { ok: true, user: USER }, {
          "Set-Cookie": `${COOKIE}=${makeSession(USER)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_MS / 1000}`,
        });
        return;
      }
      if (pathname === "/api/logout" && req.method === "POST") {
        sendJson(res, 200, { ok: true }, { "Set-Cookie": `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` });
        return;
      }

      const user = readSession(req);
      if (!user) throw new HttpError(401, "Silakan login");
      // Perlindungan CSRF: request pengubah data wajib membawa header khusus dari aplikasi.
      if (req.method !== "GET" && req.headers["x-dashboard"] !== "1") throw new HttpError(403, "Request ditolak");

      if (pathname === "/api/me") {
        sendJson(res, 200, { user });
        return;
      }

      if (pathname === "/api/stream") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-store",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
        });
        res.write(`data: ${JSON.stringify({ type: "hello", wa: waStatus.state })}\n\n`);
        streams.add(res);
        req.on("close", () => streams.delete(res));
        return;
      }

      for (const r of routes) {
        if (r.method !== req.method) continue;
        const match = r.pattern.exec(pathname);
        if (!match) continue;
        let bodyCache: Promise<Record<string, unknown>> | null = null;
        const result = await r.handler({
          req,
          res,
          params: match.slice(1),
          query: url.searchParams,
          body: () => (bodyCache ??= readBody(req)),
          opts,
        });
        if (result !== undefined && !res.headersSent) sendJson(res, 200, result);
        return;
      }
      throw new HttpError(404, "Endpoint tidak ditemukan");
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 500;
      if (status === 500) log("[dashboard] error:", String(error));
      if (!res.headersSent) {
        sendJson(res, status, { error: error instanceof HttpError ? error.message : "Terjadi kesalahan server" });
      } else {
        res.end();
      }
    }
  });

  server.on("error", (error) => log("[dashboard] gagal start:", String(error)));
  server.listen(port, host, () => log(`[dashboard] berjalan di http://${host}:${port}`));
  return server;
}
