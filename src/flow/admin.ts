import { ADMIN_PERSON, ADMIN_WA_ID, formatRupiah } from "../config";
import type { Order } from "../db";
import {
  activeLeads,
  addMessage,
  ensureContact,
  findContactByNumber,
  getContact,
  latestOrder,
  now,
  orderByInvoice,
  updateContact,
  updateOrder,
} from "../db";
import { renderReceiptPdf } from "../doc/invoice";
import { Messenger } from "../messenger";
import { contactCard } from "./notify";
import { sendAsHuman } from "./inbound";

const HELP = `Perintah admin:
/list - daftar lead terbaru
/info 628xx - detail satu client
/off 628xx - matikan bot, chat diambil alih admin
/on 628xx - nyalakan bot lagi
/ok INV-xxx atau /ok 628xx - konfirmasi pembayaran, bot kirim kwitansi ke client
/help - tampilkan bantuan ini`;

/** Ubah input nomor bebas (+62..., 0812..., 628...) jadi wa_id. */
export function toWaId(input: string): string {
  let digits = input.replace(/[^0-9]/g, "");
  if (digits.startsWith("0")) digits = "62" + digits.slice(1);
  if (digits.startsWith("8")) digits = "62" + digits;
  return `${digits}@c.us`;
}

const phone = (waId: string) => {
  const contact = getContact(waId);
  return contact?.phone ? "+" + contact.phone : waId.replace(/@.*$/, "");
};

/**
 * Admin mengetik nomor telepon, tapi contact bisa tersimpan dengan ID @lid
 * (format baru WhatsApp). Cari dulu di database, baru jatuh ke format @c.us.
 */
function resolveWaId(input: string): string {
  return findContactByNumber(input)?.wa_id ?? toWaId(input);
}

/** Tangani pesan dari nomor admin. Mengembalikan true kalau pesan sudah diproses sebagai perintah. */
export async function handleAdmin(text: string, messenger: Messenger): Promise<boolean> {
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) return false;
  const [rawCommand, ...rest] = trimmed.split(/\s+/);
  const command = rawCommand.toLowerCase();
  const argument = rest.join(" ").trim();

  switch (command) {
    case "/help":
      await messenger.sendText(ADMIN_WA_ID, HELP);
      return true;

    case "/list": {
      const leads = activeLeads();
      if (leads.length === 0) {
        await messenger.sendText(ADMIN_WA_ID, "Belum ada lead.");
        return true;
      }
      const lines = leads.map((lead) => {
        const order = latestOrder(lead.wa_id);
        const status = lead.bot_enabled ? lead.stage : `${lead.stage} (BOT OFF)`;
        const nilai = order?.total ? ` - ${formatRupiah(order.total)}` : "";
        return `- ${lead.nama ?? lead.push_name ?? "tanpa nama"} ${phone(lead.wa_id)} [${status}]${nilai}`;
      });
      await messenger.sendText(ADMIN_WA_ID, `Lead terbaru:\n${lines.join("\n")}`);
      return true;
    }

    case "/info": {
      if (!argument) return reply(messenger, "Format: /info 628xxxxxxxx");
      const waId = resolveWaId(argument);
      const contact = getContact(waId);
      if (!contact) return reply(messenger, "Nomor itu belum pernah chat.");
      await messenger.sendText(
        ADMIN_WA_ID,
        `${contactCard(contact, latestOrder(waId))}\nBot: ${contact.bot_enabled ? "aktif" : "MATI"}`
      );
      return true;
    }

    case "/off":
    case "/on": {
      if (!argument) return reply(messenger, `Format: ${command} 628xxxxxxxx`);
      const waId = resolveWaId(argument);
      ensureContact(waId);
      const enabled = command === "/on" ? 1 : 0;
      updateContact(waId, { bot_enabled: enabled });
      await messenger.sendText(
        ADMIN_WA_ID,
        enabled
          ? `Bot dinyalakan lagi untuk ${phone(waId)}.`
          : `Bot dimatikan untuk ${phone(waId)}. Semua chat dari nomor itu tidak akan dibalas otomatis.`
      );
      return true;
    }

    case "/ok": {
      if (!argument) return reply(messenger, "Format: /ok INV/MAN/202609/001 atau /ok 628xxxxxxxx");
      const order = argument.includes("/")
        ? orderByInvoice(argument)
        : latestOrder(resolveWaId(argument));
      if (!order) return reply(messenger, "Order tidak ketemu. Cek lagi nomor invoice atau nomor WA-nya.");

      if (!getContact(order.wa_id)) return reply(messenger, "Data client tidak ketemu.");
      await confirmPayment(order, messenger);

      await messenger.sendText(
        ADMIN_WA_ID,
        `Siap. Kwitansi ${order.invoice_no} sudah dikirim ke ${phone(order.wa_id)}.`
      );
      return true;
    }

    default:
      await messenger.sendText(ADMIN_WA_ID, `Perintah tidak dikenal.\n\n${HELP}`);
      return true;
  }
}

async function reply(messenger: Messenger, text: string): Promise<true> {
  await messenger.sendText(ADMIN_WA_ID, text);
  return true;
}

/**
 * Konfirmasi DP: buat kwitansi, kirim ke client, tandai order dp_lunas.
 * Dipakai perintah WhatsApp /ok dan tombol "Konfirmasi DP" di dashboard.
 */
export async function confirmPayment(order: Order, messenger: Messenger): Promise<string> {
  const contact = getContact(order.wa_id);
  if (!contact) throw new Error("Data client tidak ketemu");
  const receiptPath = await renderReceiptPdf(contact, order);
  updateOrder(order.id, { status: "dp_lunas", receipt_path: receiptPath });
  updateContact(order.wa_id, { stage: "dibayar" });

  const pesan = `Kak, DP-nya sudah masuk dan terkonfirmasi ya. Ini aku kirim kwitansinya, dikonfirmasi langsung oleh ${ADMIN_PERSON.name} selaku ${ADMIN_PERSON.title}. Jadwal pengerjaan nanti dikonfirmasi ulang sama tim operasional maksimal H-1.`;
  await sendAsHuman(order.wa_id, pesan, messenger);
  await messenger.sendDocument(
    order.wa_id,
    receiptPath,
    `Kwitansi pembayaran DP - ${order.invoice_no} (${ADMIN_PERSON.name}, ${ADMIN_PERSON.title})`
  );
  addMessage(order.wa_id, "assistant", pesan);
  addMessage(order.wa_id, "assistant", "(mengirim kwitansi pembayaran DP ke client)");
  updateContact(order.wa_id, { last_outbound_at: now() });
  return receiptPath;
}
