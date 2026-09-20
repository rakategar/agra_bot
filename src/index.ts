import path from "path";
import qrcode from "qrcode-terminal";
import type { Page } from "puppeteer";
import { Client, LocalAuth, Message, MessageMedia } from "whatsapp-web.js";
import { ADMIN_WA_ID, CONFIG, DATA_DIR } from "./config";
import { Messenger, sleep } from "./messenger";
import { log } from "./log";
import { handleInbound } from "./flow/inbound";
import { handlePaymentProof } from "./flow/media";
import { handleAdmin } from "./flow/admin";
import { startFollowupScheduler } from "./flow/followup";
import { closeRenderer } from "./doc/render";
import { markSeen, patchMediaSending, setChatState } from "./wa-page";

if (!CONFIG.anthropicApiKey) {
  console.error("ANTHROPIC_API_KEY belum diisi di file .env. Lihat .env.example");
  process.exit(1);
}

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: path.join(DATA_DIR, "wwebjs_auth") }),
  puppeteer: { headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] },
});

const messenger: Messenger = {
  async sendText(waId, text) {
    await client.sendMessage(waId, text);
  },
  async sendImage(waId, filePath, caption) {
    const media = MessageMedia.fromFilePath(filePath);
    await client.sendMessage(waId, media, { caption });
  },
  async sendDocument(waId, filePath, caption) {
    const media = MessageMedia.fromFilePath(filePath);
    await client.sendMessage(waId, media, { caption, sendMediaAsDocument: true });
  },
  async typing(waId, ms) {
    try {
      await setChatState(page(), waId, "typing");
      await sleep(ms);
      await setChatState(page(), waId, "stop");
    } catch (error) {
      log("[typing] gagal:", String(error));
      await sleep(ms);
    }
  },
};

client.on("qr", (qr) => {
  console.log("\nScan QR ini pakai WhatsApp bot (Perangkat tertaut):\n");
  qrcode.generate(qr, { small: true });
});

client.on("loading_screen", (percent, message) => log(`[loading] ${percent}% ${message}`));
client.on("change_state", (state) => log("[state]", state));
client.on("authenticated", () => log("Autentikasi berhasil."));
client.on("auth_failure", (msg) => log("Autentikasi gagal:", msg));
client.on("disconnected", (reason) => log("Terputus dari WhatsApp:", reason));

/** Halaman puppeteer milik client - dipakai untuk tambalan dan aksi tingkat rendah. */
function page(): Page {
  const pupPage = (client as unknown as { pupPage: Page | null }).pupPage;
  if (!pupPage) throw new Error("Halaman WhatsApp Web belum siap");
  return pupPage;
}

client.on("ready", async () => {
  await patchMediaSending(page());
  log(`Putri siap. Model: ${CONFIG.model}`);
  log(`Admin human: ${ADMIN_WA_ID}`);
  log(`Follow-up otomatis setelah ${CONFIG.followupHours} jam tanpa balasan.`);
  startFollowupScheduler(messenger);
});

/**
 * Chat pribadi bisa datang dengan dua format ID:
 * - 628xx@c.us  (format lama, berbasis nomor telepon)
 * - 1234@lid    (format baru WhatsApp, ID tersamar)
 * Keduanya harus dilayani. Yang diabaikan hanya grup (@g.us), channel, dan status.
 */
function isPrivateChat(waId: string): boolean {
  return waId.endsWith("@c.us") || waId.endsWith("@lid");
}

/** Nomor telepon asli pengirim - untuk ID @lid perlu diambil dari kontak. */
async function resolvePhone(msg: Message): Promise<string | undefined> {
  if (msg.from.endsWith("@c.us")) return msg.from.replace("@c.us", "");
  const chatId = await resolveChatId(msg.from);
  if (chatId.endsWith("@c.us")) return chatId.replace("@c.us", "");
  try {
    const contact = await msg.getContact();
    return contact.number ?? undefined;
  } catch (error) {
    log("[resolvePhone] gagal:", String(error));
    return undefined;
  }
}

const chatIdCache = new Map<string, string>();

/**
 * WhatsApp memberi sebagian chat pribadi ID format baru "123@lid".
 * Kirim teks ke ID itu masih jalan, tapi kirim media dan getChat() gagal
 * ("Data passed to getter must include an id property"). Jadi ID @lid
 * ditukar dulu ke ID nomor telepon "628xx@c.us" sebelum dipakai.
 */
async function resolveChatId(waId: string): Promise<string> {
  if (!waId.endsWith("@lid")) return waId;
  const cached = chatIdCache.get(waId);
  if (cached) return cached;
  try {
    const [pair] = await client.getContactLidAndPhone([waId]);
    if (pair?.pn?.endsWith("@c.us")) {
      chatIdCache.set(waId, pair.pn);
      log(`[lid] ${waId} -> ${pair.pn}`);
      return pair.pn;
    }
  } catch (error) {
    log("[lid] gagal resolve:", String(error));
  }
  log(`[lid] ${waId} tidak bisa dipetakan ke nomor telepon, memakai ID apa adanya`);
  return waId;
}

async function isFromAdmin(msg: Message): Promise<boolean> {
  if (msg.from === ADMIN_WA_ID) return true;
  const phone = await resolvePhone(msg);
  return phone === CONFIG.adminNumber;
}

client.on("message", async (msg) => {
  try {
    log(
      `[masuk] from=${msg.from} type=${msg.type} media=${msg.hasMedia} body=${JSON.stringify(
        (msg.body ?? "").slice(0, 80)
      )}`
    );

    if (msg.from === "status@broadcast" || msg.isStatus) return;
    if (!isPrivateChat(msg.from)) {
      log(`[abaikan] bukan chat pribadi: ${msg.from}`);
      return;
    }

    const chatId = await resolveChatId(msg.from);

    // Tandai sudah dibaca supaya client melihat centang biru seperti admin manusia.
    try {
      await markSeen(page(), chatId);
    } catch (error) {
      log("[sendSeen] gagal:", String(error));
    }

    if (await isFromAdmin(msg)) {
      const handled = await handleAdmin(msg.body ?? "", messenger);
      if (!handled) log("[admin] pesan bukan perintah, diabaikan");
      return;
    }

    const contact = await msg.getContact().catch(() => null);
    const pushName = contact?.pushname || contact?.name || undefined;
    const phone = await resolvePhone(msg);

    if (msg.hasMedia) {
      const media = await msg.downloadMedia();
      if (media && media.mimetype.startsWith("image/")) {
        const extension = media.mimetype.split("/")[1]?.split(";")[0] ?? "jpg";
        await handlePaymentProof(
          chatId,
          Buffer.from(media.data, "base64"),
          extension,
          messenger,
          msg.body || undefined,
          { pushName, phone }
        );
        return;
      }
      log(`[abaikan] media non-gambar: ${media?.mimetype ?? "tidak bisa diunduh"}`);
      if (!msg.body?.trim()) return;
    }

    if (!msg.body?.trim()) {
      log("[abaikan] pesan tanpa teks");
      return;
    }
    handleInbound(chatId, msg.body.trim(), { pushName, phone }, messenger);
  } catch (error) {
    log("[message] error:", String(error));
    console.error(error);
  }
});

async function shutdown() {
  log("Menutup...");
  await closeRenderer().catch(() => undefined);
  await client.destroy().catch(() => undefined);
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

client.initialize();
