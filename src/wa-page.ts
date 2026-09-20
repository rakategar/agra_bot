import type { Page } from "puppeteer";
import { log } from "./log";

/**
 * Tambalan untuk whatsapp-web.js 1.34.7 di atas WhatsApp Web versi baru (2.3000.104x).
 *
 * Saat mengirim media, whatsapp-web.js menyalin objek model MediaData apa adanya
 * ke dalam pesan (`...mediaOptions` sekaligus `...mediaOptions.toJSON()`). Build
 * WhatsApp Web terbaru menolak properti internal model itu dan melempar
 * "Data passed to getter must include an id property (it's how we memoize) but got undefined",
 * sehingga semua foto/dokumen gagal terkirim sementara teks tetap jalan.
 *
 * Tambalan ini membuat processMediaData mengembalikan objek biasa hasil toJSON(),
 * jadi yang disalin ke pesan hanya field yang memang dipahami WhatsApp.
 * Sudah diuji: dengan toJSON() saja pengiriman media berhasil.
 */
const MEDIA_PATCH = `(() => {
  if (!window.WWebJS || window.WWebJS.__mediaPatchApplied) return "dilewati";
  const original = window.WWebJS.processMediaData;
  window.WWebJS.processMediaData = async function (mediaInfo, options) {
    const mediaData = await original(mediaInfo, options);
    if (!mediaData || typeof mediaData.toJSON !== "function") return mediaData;
    const plain = mediaData.toJSON();
    plain.preview = mediaData.preview;
    if (mediaData.mediaHandle) plain.mediaHandle = mediaData.mediaHandle;
    return plain;
  };
  window.WWebJS.__mediaPatchApplied = true;
  return "diterapkan";
})()`;

export async function patchMediaSending(page: Page): Promise<void> {
  try {
    const status = await page.evaluate(MEDIA_PATCH);
    log("[patch] pengiriman media:", String(status));
  } catch (error) {
    log("[patch] gagal menerapkan tambalan media:", String(error));
  }
}

/**
 * Tandai chat sudah dibaca. client.getChatById() gagal di build WhatsApp Web baru
 * (error IndexedDB), sedangkan WWebJS.sendSeen tidak butuh model chat.
 */
export async function markSeen(page: Page, chatId: string): Promise<void> {
  await page.evaluate(`window.WWebJS.sendSeen(${JSON.stringify(chatId)})`);
}

/** Indikator "sedang mengetik" tanpa perlu model chat. */
export async function setChatState(
  page: Page,
  chatId: string,
  state: "typing" | "stop"
): Promise<void> {
  await page.evaluate(
    `window.WWebJS.sendChatstate(${JSON.stringify(state)}, ${JSON.stringify(chatId)})`
  );
}
