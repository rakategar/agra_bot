/**
 * Abstraksi pengiriman pesan supaya logika bot bisa dijalankan
 * lewat WhatsApp asli maupun simulator terminal (npm run sim).
 */
export interface Messenger {
  sendText(waId: string, text: string): Promise<void>;
  sendImage(waId: string, filePath: string, caption?: string): Promise<void>;
  sendDocument(waId: string, filePath: string, caption?: string): Promise<void>;
  /** Indikator "sedang mengetik" - opsional. */
  typing?(waId: string, ms: number): Promise<void>;
}

/** Pecah balasan panjang jadi beberapa bubble seperti orang chat. */
export function splitBubbles(text: string): string[] {
  const clean = text.trim();
  if (clean.length <= 220) return [clean];
  const paragraphs = clean.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  if (paragraphs.length > 1) return paragraphs.slice(0, 3);
  const sentences = clean.match(/[^.!?]+[.!?]*\s*/g) ?? [clean];
  const bubbles: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if ((current + sentence).length > 200 && current) {
      bubbles.push(current.trim());
      current = "";
    }
    current += sentence;
  }
  if (current.trim()) bubbles.push(current.trim());
  return bubbles.slice(0, 3);
}

/** Delay mengetik proporsional panjang teks (dibatasi supaya demo tidak lama). */
export function typingDelay(text: string): number {
  return Math.min(4000, 700 + text.length * 22);
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
