import fs from "fs";
import path from "path";
import { PAYMENT_DIR } from "../config";
import { addMessage, ensureContact, latestOrder, now, updateContact, updateOrder } from "../db";
import { Messenger } from "../messenger";
import { notifyPaymentProof } from "./notify";
import { Identity, sendAsHuman } from "./inbound";
import { getSettings } from "../settings";

/**
 * Client mengirim gambar - diperlakukan sebagai bukti transfer.
 * File disimpan, order ditandai menunggu verifikasi, dan gambar diteruskan ke admin human.
 * Bot TIDAK pernah menyatakan pembayaran diterima; itu wewenang admin.
 */
export async function handlePaymentProof(
  waId: string,
  buffer: Buffer,
  extension: string,
  messenger: Messenger,
  caption?: string,
  identity: Identity = {}
): Promise<void> {
  const contact = ensureContact(waId, identity.pushName, identity.phone);
  const filePath = path.join(
    PAYMENT_DIR,
    `${waId.replace(/@.*$/, "")}-${Date.now()}.${extension || "jpg"}`
  );
  fs.writeFileSync(filePath, buffer);

  let order = latestOrder(waId);
  if (order) {
    order = updateOrder(order.id, { proof_path: filePath, status: "menunggu_verifikasi" });
  }
  updateContact(waId, { stage: "menunggu_verifikasi", last_inbound_at: now(), followup_sent: 0 });
  addMessage(
    waId,
    "user",
    `(client mengirim foto bukti transfer${caption ? `, keterangan: ${caption}` : ""})`
  );

  await notifyPaymentProof(messenger, contact, order, filePath);

  if (!contact.bot_enabled || !getSettings().bot.globalEnabled) return;
  const reply =
    order?.invoice_no
      ? `Makasih kak, bukti transfernya sudah aku terima. Aku teruskan dulu ke tim keuangan buat dicek ya, nanti aku kabari lagi kalau sudah masuk.`
      : `Makasih kak, fotonya sudah aku terima. Aku cek dulu ke tim ya, sebentar.`;
  await sendAsHuman(waId, reply, messenger);
  addMessage(waId, "assistant", reply);
  updateContact(waId, { last_outbound_at: now() });
}
