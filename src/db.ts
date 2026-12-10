import { DatabaseSync } from "node:sqlite";
import { CONFIG } from "./config";
import { emit } from "./events";

// node:sqlite bawaan Node 22+ - tidak perlu dependency native tambahan.
export const db = new DatabaseSync(CONFIG.dbPath);
db.exec("PRAGMA journal_mode = WAL;");

db.exec(`
CREATE TABLE IF NOT EXISTS contacts (
  wa_id            TEXT PRIMARY KEY,
  push_name        TEXT,
  phone            TEXT,
  nama             TEXT,
  perusahaan       TEXT,
  lokasi           TEXT,
  stage            TEXT NOT NULL DEFAULT 'baru',
  bot_enabled      INTEGER NOT NULL DEFAULT 1,
  followup_sent    INTEGER NOT NULL DEFAULT 0,
  admin_notified   INTEGER NOT NULL DEFAULT 0,
  last_inbound_at  INTEGER,
  last_outbound_at INTEGER,
  created_at       INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  wa_id      TEXT NOT NULL,
  role       TEXT NOT NULL,
  body       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_wa ON messages(wa_id, id);

CREATE TABLE IF NOT EXISTS orders (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  wa_id         TEXT NOT NULL,
  invoice_no    TEXT UNIQUE,
  unit_key      TEXT,
  luas_ha       REAL,
  harga_per_ha  INTEGER,
  total         INTEGER,
  dp            INTEGER,
  jadwal        TEXT,
  status        TEXT NOT NULL DEFAULT 'draft',
  invoice_path  TEXT,
  proof_path    TEXT,
  receipt_path  TEXT,
  created_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_wa ON orders(wa_id, id);

CREATE TABLE IF NOT EXISTS products (
  key             TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  aliases         TEXT NOT NULL DEFAULT '[]',
  stock           INTEGER NOT NULL DEFAULT 0,
  price_per_ha    INTEGER NOT NULL DEFAULT 0,
  photo           TEXT,
  photo_caption   TEXT,
  headline        TEXT,
  specs           TEXT NOT NULL DEFAULT '{}',
  best_for        TEXT,
  active          INTEGER NOT NULL DEFAULT 1,
  sort            INTEGER NOT NULL DEFAULT 0,
  updated_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS llm_usage (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  wa_id      TEXT,
  kind       TEXT NOT NULL,
  input      INTEGER NOT NULL,
  output     INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_time ON messages(created_at);

-- Nomor yang pesannya diabaikan total (penagih utang, spam, atau dihapus admin).
CREATE TABLE IF NOT EXISTS ignored_senders (
  wa_id      TEXT PRIMARY KEY,
  reason     TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`);

// Migrasi ringan untuk database yang dibuat sebelum kolom phone ada.
const contactColumns = (db.prepare("PRAGMA table_info(contacts)").all() as { name: string }[]).map(
  (row) => row.name
);
if (!contactColumns.includes("phone")) {
  db.exec("ALTER TABLE contacts ADD COLUMN phone TEXT;");
}
for (const column of ["notes", "ai_summary"]) {
  if (!contactColumns.includes(column)) db.exec(`ALTER TABLE contacts ADD COLUMN ${column} TEXT;`);
}
for (const column of ["ai_summary_at", "dash_seen_at"]) {
  if (!contactColumns.includes(column)) {
    db.exec(`ALTER TABLE contacts ADD COLUMN ${column} INTEGER;`);
    // Chat lama dianggap sudah dibaca saat dashboard pertama kali dipasang.
    if (column === "dash_seen_at") db.exec(`UPDATE contacts SET dash_seen_at = ${Date.now()};`);
  }
}
const messageColumns = (db.prepare("PRAGMA table_info(messages)").all() as { name: string }[]).map(
  (row) => row.name
);
if (!messageColumns.includes("source")) {
  // client | bot | admin (dari dashboard) | system (catatan aksi)
  db.exec("ALTER TABLE messages ADD COLUMN source TEXT;");
  db.exec(`UPDATE messages SET source = CASE
    WHEN role = 'user' THEN 'client'
    WHEN body LIKE '(%' THEN 'system'
    ELSE 'bot' END;`);
}

export interface Contact {
  wa_id: string;
  push_name: string | null;
  phone: string | null;
  nama: string | null;
  perusahaan: string | null;
  lokasi: string | null;
  stage: string;
  bot_enabled: number;
  followup_sent: number;
  admin_notified: number;
  last_inbound_at: number | null;
  last_outbound_at: number | null;
  created_at: number;
  notes?: string | null;
  ai_summary?: string | null;
  ai_summary_at?: number | null;
  dash_seen_at?: number | null;
}

export interface Order {
  id: number;
  wa_id: string;
  invoice_no: string | null;
  unit_key: string | null;
  luas_ha: number | null;
  harga_per_ha: number | null;
  total: number | null;
  dp: number | null;
  jadwal: string | null;
  status: string;
  invoice_path: string | null;
  proof_path: string | null;
  receipt_path: string | null;
  created_at: number;
}

export const now = () => Date.now();

export function getContact(waId: string): Contact | undefined {
  return db.prepare("SELECT * FROM contacts WHERE wa_id = ?").get(waId) as unknown as Contact | undefined;
}

export function ensureContact(waId: string, pushName?: string, phone?: string): Contact {
  const existing = getContact(waId);
  if (existing) {
    if (pushName && !existing.push_name) updateContact(waId, { push_name: pushName });
    if (phone && !existing.phone) updateContact(waId, { phone });
    return getContact(waId)!;
  }
  db.prepare(
    "INSERT INTO contacts (wa_id, push_name, phone, created_at) VALUES (?, ?, ?, ?)"
  ).run(waId, pushName ?? null, phone ?? null, now());
  emit({ type: "contact", wa_id: waId });
  return getContact(waId)!;
}

/**
 * Cari contact dari input bebas admin: bisa wa_id penuh, nomor telepon,
 * atau ID LID. Dipakai perintah /off, /on, /info, /ok.
 */
export function findContactByNumber(input: string): Contact | undefined {
  const digits = input.replace(/[^0-9]/g, "");
  if (!digits) return undefined;
  const normalized = digits.startsWith("0") ? "62" + digits.slice(1) : digits;
  return db
    .prepare(
      `SELECT * FROM contacts
       WHERE wa_id = ? OR wa_id LIKE ? OR phone = ? OR phone LIKE ?
       ORDER BY COALESCE(last_inbound_at, created_at) DESC LIMIT 1`
    )
    .get(`${normalized}@c.us`, `${normalized}@%`, normalized, `%${normalized}`) as unknown as
    | Contact
    | undefined;
}

const CONTACT_FIELDS = [
  "push_name",
  "phone",
  "nama",
  "perusahaan",
  "lokasi",
  "stage",
  "bot_enabled",
  "followup_sent",
  "admin_notified",
  "last_inbound_at",
  "last_outbound_at",
  "notes",
  "ai_summary",
  "ai_summary_at",
  "dash_seen_at",
] as const;

export function updateContact(waId: string, patch: Partial<Record<(typeof CONTACT_FIELDS)[number], unknown>>): void {
  const entries = Object.entries(patch).filter(([key]) =>
    (CONTACT_FIELDS as readonly string[]).includes(key)
  );
  if (entries.length === 0) return;
  const setSql = entries.map(([key]) => `${key} = ?`).join(", ");
  db.prepare(`UPDATE contacts SET ${setSql} WHERE wa_id = ?`).run(
    ...entries.map(([, value]) => value as never),
    waId
  );
  emit({ type: "contact", wa_id: waId });
}

export type MessageSource = "client" | "bot" | "admin" | "system";

export function addMessage(
  waId: string,
  role: "user" | "assistant",
  body: string,
  source?: MessageSource
): void {
  const src: MessageSource =
    source ?? (role === "user" ? "client" : body.startsWith("(") ? "system" : "bot");
  const createdAt = now();
  const info = db
    .prepare("INSERT INTO messages (wa_id, role, body, created_at, source) VALUES (?, ?, ?, ?, ?)")
    .run(waId, role, body, createdAt, src);
  emit({
    type: "message",
    wa_id: waId,
    id: Number(info.lastInsertRowid),
    role,
    source: src,
    body,
    created_at: createdAt,
  });
}

export function logUsage(waId: string | null, kind: string, input: number, output: number): void {
  db.prepare(
    "INSERT INTO llm_usage (wa_id, kind, input, output, created_at) VALUES (?, ?, ?, ?, ?)"
  ).run(waId, kind, input, output, now());
}

export function history(waId: string, limit = 24): { role: "user" | "assistant"; body: string }[] {
  const rows = db
    .prepare("SELECT role, body FROM messages WHERE wa_id = ? ORDER BY id DESC LIMIT ?")
    .all(waId, limit) as { role: "user" | "assistant"; body: string }[];
  return rows.reverse();
}

/** Order aktif terakhir milik satu client (draft atau sudah ada invoice). */
export function latestOrder(waId: string): Order | undefined {
  return db
    .prepare("SELECT * FROM orders WHERE wa_id = ? ORDER BY id DESC LIMIT 1")
    .get(waId) as unknown as Order | undefined;
}

export function orderByInvoice(invoiceNo: string): Order | undefined {
  return db
    .prepare("SELECT * FROM orders WHERE invoice_no = ? COLLATE NOCASE")
    .get(invoiceNo) as unknown as Order | undefined;
}

export function createOrder(waId: string, patch: Partial<Order>): Order {
  const info = db
    .prepare("INSERT INTO orders (wa_id, created_at) VALUES (?, ?)")
    .run(waId, now());
  const id = Number(info.lastInsertRowid);
  if (Object.keys(patch).length > 0) updateOrder(id, patch);
  emit({ type: "order", wa_id: waId, id });
  return db.prepare("SELECT * FROM orders WHERE id = ?").get(id) as unknown as Order;
}

const ORDER_FIELDS = [
  "invoice_no",
  "unit_key",
  "luas_ha",
  "harga_per_ha",
  "total",
  "dp",
  "jadwal",
  "status",
  "invoice_path",
  "proof_path",
  "receipt_path",
] as const;

export function updateOrder(id: number, patch: Partial<Order>): Order {
  const entries = Object.entries(patch).filter(([key]) =>
    (ORDER_FIELDS as readonly string[]).includes(key)
  );
  if (entries.length > 0) {
    const setSql = entries.map(([key]) => `${key} = ?`).join(", ");
    db.prepare(`UPDATE orders SET ${setSql} WHERE id = ?`).run(
      ...entries.map(([, value]) => value as never),
      id
    );
  }
  const fresh = db.prepare("SELECT * FROM orders WHERE id = ?").get(id) as unknown as Order;
  if (fresh) emit({ type: "order", wa_id: fresh.wa_id, id });
  return fresh;
}

/** Nomor invoice berjalan: INV/MAN/YYYYMM/NNN */
export function nextInvoiceNumber(): string {
  const d = new Date();
  const prefix = `INV/MAN/${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}/`;
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM orders WHERE invoice_no LIKE ?")
    .get(`${prefix}%`) as { n: number };
  return prefix + String(row.n + 1).padStart(3, "0");
}

export function activeLeads(): Contact[] {
  return db
    .prepare("SELECT * FROM contacts ORDER BY COALESCE(last_inbound_at, created_at) DESC LIMIT 20")
    .all() as unknown as Contact[];
}

export function followupCandidates(cutoff: number): Contact[] {
  return db
    .prepare(
      `SELECT * FROM contacts
       WHERE bot_enabled = 1
         AND followup_sent = 0
         AND last_inbound_at IS NOT NULL
         AND last_inbound_at < ?
         AND stage NOT IN ('lunas', 'dibayar', 'batal')`
    )
    .all(cutoff) as unknown as Contact[];
}
