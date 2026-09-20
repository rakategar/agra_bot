/**
 * Simulator terminal: menguji otak Putri tanpa perlu menyambung WhatsApp.
 *   npm run sim
 * Ketik pesan sebagai client. Awali dengan "!" untuk berperan sebagai admin
 * (contoh: !/list, !/ok INV/MAN/202609/001). Ketik "!bukti" untuk mensimulasikan
 * client mengirim foto bukti transfer. Ctrl+C untuk keluar.
 */
import fs from "fs";
import path from "path";
import readline from "readline";
import { ADMIN_WA_ID, ASSET_DIR, CONFIG } from "./config";
import { addMessage, ensureContact, now, updateContact } from "./db";
import { Messenger } from "./messenger";
import { respond } from "./flow/inbound";
import { handlePaymentProof } from "./flow/media";
import { handleAdmin } from "./flow/admin";
import { closeRenderer } from "./doc/render";

if (!CONFIG.anthropicApiKey) {
  console.error("ANTHROPIC_API_KEY belum diisi di file .env");
  process.exit(1);
}

const CLIENT_WA_ID = (process.env.SIM_CLIENT ?? "628111222333") + "@c.us";

const label = (waId: string) => (waId === ADMIN_WA_ID ? "ADMIN" : "CLIENT");

const messenger: Messenger = {
  async sendText(waId, text) {
    console.log(`\n  Putri -> ${label(waId)}: ${text}`);
  },
  async sendImage(waId, filePath, caption) {
    console.log(`\n  Putri -> ${label(waId)} [FOTO ${path.basename(filePath)}]${caption ? ` ${caption}` : ""}`);
  },
  async sendDocument(waId, filePath, caption) {
    console.log(`\n  Putri -> ${label(waId)} [FILE ${filePath}]${caption ? ` ${caption}` : ""}`);
  },
  async typing() {
    // tanpa delay di simulator
  },
};

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

console.log("Simulator Putri. Nomor client simulasi:", CLIENT_WA_ID);
console.log('Awali "!" untuk perintah admin, "!bukti" untuk kirim bukti transfer.\n');
rl.setPrompt("client> ");
rl.prompt();

rl.on("line", async (line) => {
  const text = line.trim();
  if (!text) return rl.prompt();

  try {
    if (text === "!bukti") {
      const dummy = path.join(ASSET_DIR, "units", "t25.jpg");
      await handlePaymentProof(
        CLIENT_WA_ID,
        fs.readFileSync(dummy),
        "jpg",
        messenger,
        "bukti transfer DP"
      );
    } else if (text.startsWith("!")) {
      const handled = await handleAdmin(text.slice(1), messenger);
      if (!handled) console.log("  (bukan perintah admin)");
    } else {
      ensureContact(CLIENT_WA_ID, "Client Simulasi");
      addMessage(CLIENT_WA_ID, "user", text);
      updateContact(CLIENT_WA_ID, { last_inbound_at: now(), followup_sent: 0 });
      await respond(CLIENT_WA_ID, messenger);
    }
  } catch (error) {
    console.error("[sim]", error);
  }
  rl.prompt();
});

rl.on("close", async () => {
  await closeRenderer().catch(() => undefined);
  process.exit(0);
});
