/**
 * Skrip uji percakapan non-interaktif:
 *   npm run flow -- "halo mau sewa drone" "lahan 45 ha di kampar" "!bukti" "!/list"
 * Setiap argumen = satu pesan client. Awali "!" untuk perintah admin,
 * "!bukti" untuk mensimulasikan client mengirim foto bukti transfer.
 * Riwayat nomor uji dihapus setiap kali dijalankan.
 */
import path from "path";
import { ADMIN_WA_ID, ASSET_DIR } from "./config";
import { addMessage, db, ensureContact, now, updateContact } from "./db";
import { Messenger } from "./messenger";
import { respond } from "./flow/inbound";
import { handleAdmin } from "./flow/admin";
import { handlePaymentProof } from "./flow/media";
import { closeRenderer } from "./doc/render";
import fs from "fs";

const WA = "628111222333@c.us";
const messenger: Messenger = {
  async sendText(waId, text) {
    console.log(`PUTRI->${waId === ADMIN_WA_ID ? "ADMIN" : "CLIENT"}: ${text}`);
  },
  async sendImage(waId, filePath, caption) {
    console.log(`PUTRI->${waId === ADMIN_WA_ID ? "ADMIN" : "CLIENT"} [FOTO ${path.basename(filePath)}] ${caption ?? ""}`);
  },
  async sendDocument(waId, filePath, caption) {
    console.log(`PUTRI->${waId === ADMIN_WA_ID ? "ADMIN" : "CLIENT"} [FILE ${path.basename(filePath)}] ${caption ?? ""}`);
  },
  async typing() {},
};

async function say(text: string) {
  console.log(`\nCLIENT: ${text}`);
  ensureContact(WA, "Budi Test");
  addMessage(WA, "user", text);
  updateContact(WA, { last_inbound_at: now(), followup_sent: 0 });
  await respond(WA, messenger);
}

async function main() {
  db.exec(`DELETE FROM messages WHERE wa_id='${WA}'; DELETE FROM orders WHERE wa_id='${WA}'; DELETE FROM contacts WHERE wa_id='${WA}';`);
  for (const line of process.argv.slice(2)) {
    if (line.startsWith("!bukti")) {
      await handlePaymentProof(WA, fs.readFileSync(path.join(ASSET_DIR, "units", "t25.jpg")), "jpg", messenger, "transfer DP");
    } else if (line.startsWith("!")) {
      console.log(`\nADMIN: ${line.slice(1)}`);
      await handleAdmin(line.slice(1), messenger);
    } else {
      await say(line);
    }
  }
  await closeRenderer();
}
main().catch((e) => { console.error(e); process.exit(1); });
