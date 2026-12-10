import { db, now } from "../db";
import { emit } from "../events";
import { log } from "../log";

/**
 * Penyaring pesan non-bisnis. Pesan penagihan utang / pinjol / paylater
 * tidak boleh tampil di dashboard (dipakai untuk pitching ke client),
 * dan bot tidak membalasnya.
 */
const LENDER_BRANDS =
  /\b(kredivo|akulaku|spaylater|shopee ?paylater|gopaylater|gopay ?later|kredit ?pintar|adakami|easycash|indodana|home ?credit|julo|rupiah ?cepat|tunaiku|kredit ?plus|atome|uangme|dana ?cicil|findaya|pinjol|pinjaman ?online|debt ?collector|desk ?collection)\b/i;
const DEBT_WORDS = /\b(tagihan|tunggakan|angsuran|cicilan|pinjaman|hutang|utang|kredit|paylater)\b/i;
const PRESSURE_WORDS =
  /\b(jatuh ?tempo|denda|telat ?bayar|keterlambatan|segera (bayar|lunasi|melunasi)|lunasi|wanprestasi|penagihan|collection|overdue|terlambat)\b/i;

export function isDebtCollection(text: string): boolean {
  if (LENDER_BRANDS.test(text)) return true;
  return DEBT_WORDS.test(text) && PRESSURE_WORDS.test(text);
}

export function isIgnored(waId: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM ignored_senders WHERE wa_id = ?").get(waId));
}

export function ignoreSender(waId: string, reason: string): void {
  db.prepare(
    "INSERT INTO ignored_senders (wa_id, reason, created_at) VALUES (?, ?, ?) ON CONFLICT(wa_id) DO UPDATE SET reason = excluded.reason"
  ).run(waId, reason, now());
}

export function unignoreSender(waId: string): void {
  db.prepare("DELETE FROM ignored_senders WHERE wa_id = ?").run(waId);
}

/**
 * Hapus percakapan dari dashboard: semua pesan + kontak. Order tetap
 * disimpan sebagai catatan keuangan (kontaknya ikut terhapus kalau tidak ada order).
 */
export function purgeConversation(waId: string): { messages: number; contactRemoved: boolean } {
  const messages = Number(db.prepare("DELETE FROM messages WHERE wa_id = ?").run(waId).changes);
  const hasOrders = Boolean(db.prepare("SELECT 1 FROM orders WHERE wa_id = ?").get(waId));
  let contactRemoved = false;
  if (!hasOrders) {
    contactRemoved = Number(db.prepare("DELETE FROM contacts WHERE wa_id = ?").run(waId).changes) > 0;
  } else {
    db.prepare("UPDATE contacts SET dash_seen_at = ? WHERE wa_id = ?").run(now(), waId);
  }
  emit({ type: "contact_removed", wa_id: waId });
  log(`[hapus chat] ${waId}: ${messages} pesan, kontak ${contactRemoved ? "dihapus" : "dipertahankan (ada order)"}`);
  return { messages, contactRemoved };
}

/** Saat start: bersihkan percakapan penagihan yang sudah terlanjur tersimpan. */
export function sweepDebtConversations(): void {
  const rows = db.prepare("SELECT DISTINCT wa_id, body FROM messages WHERE role = 'user'").all() as {
    wa_id: string;
    body: string;
  }[];
  const hits = new Set(rows.filter((row) => isDebtCollection(row.body)).map((row) => row.wa_id));
  for (const waId of hits) {
    ignoreSender(waId, "penagihan");
    purgeConversation(waId);
  }
}
