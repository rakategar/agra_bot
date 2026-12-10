import { ADMIN_WA_ID, formatRupiah } from "../config";
import { Contact, Order, updateContact } from "../db";
import { getUnit } from "../knowledge/products";
import { Messenger } from "../messenger";

const phone = (contact: Contact) =>
  contact.phone ? "+" + contact.phone : contact.wa_id.replace(/@.*$/, "");

export function contactCard(contact: Contact, order?: Order): string {
  const lines = [
    `Nama: ${contact.nama ?? contact.push_name ?? "-"}`,
    `Nomor: ${phone(contact)}`,
    `Perusahaan: ${contact.perusahaan ?? "-"}`,
    `Lokasi: ${contact.lokasi ?? "-"}`,
  ];
  if (order) {
    const unit = order.unit_key ? getUnit(order.unit_key)?.name ?? order.unit_key : null;
    lines.push(
      `Unit: ${unit ?? "-"}`,
      `Luas: ${order.luas_ha ? `${order.luas_ha} ha` : "-"}`,
      `Jadwal: ${order.jadwal ?? "-"}`,
      `Nilai: ${order.total ? formatRupiah(order.total) : "-"}`,
      `DP: ${order.dp ? formatRupiah(order.dp) : "-"}`,
      `Invoice: ${order.invoice_no ?? "-"}`,
      `Status: ${order.status}`
    );
  }
  return lines.join("\n");
}

/** Lead baru (atau lead yang datanya baru terisi) dikirim ke admin - sekali per contact. */
export async function notifyNewLead(
  messenger: Messenger,
  contact: Contact,
  order?: Order
): Promise<void> {
  if (contact.admin_notified) return;
  await messenger.sendText(
    ADMIN_WA_ID,
    `[LEAD BARU]\n${contactCard(contact, order)}\n\nBalas /info ${phone(contact)} untuk detail, /off ${phone(contact)} untuk ambil alih chat.`
  );
  updateContact(contact.wa_id, { admin_notified: 1 });
}

export async function notifyInvoice(
  messenger: Messenger,
  contact: Contact,
  order: Order,
  pdfPath: string
): Promise<void> {
  await messenger.sendText(messengerAdmin(), `[INVOICE TERKIRIM]\n${contactCard(contact, order)}`);
  await messenger.sendDocument(messengerAdmin(), pdfPath, `Tembusan ${order.invoice_no}`);
}

export async function notifyEscalation(
  messenger: Messenger,
  contact: Contact,
  alasan: string,
  ringkasan: string
): Promise<void> {
  await messenger.sendText(
    messengerAdmin(),
    `[PERLU ADMIN]\nAlasan: ${alasan}\nRingkasan: ${ringkasan}\n\n${contactCard(contact)}\n\nKetik /off ${phone(contact)} untuk ambil alih chat.`
  );
}

export async function notifyPaymentProof(
  messenger: Messenger,
  contact: Contact,
  order: Order | undefined,
  imagePath: string
): Promise<void> {
  await messenger.sendImage(
    messengerAdmin(),
    imagePath,
    `[BUKTI TRANSFER MASUK]\n${contactCard(contact, order)}\n\nKalau sudah dicek, balas: /ok ${order?.invoice_no ?? phone(contact)}`
  );
}

const messengerAdmin = () => ADMIN_WA_ID;
