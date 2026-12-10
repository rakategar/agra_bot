import { CONFIG } from "../config";
import { addMessage, ensureContact, getContact, now, updateContact } from "../db";
import { think } from "../ai/brain";
import { Messenger, sleep, splitBubbles, typingDelay } from "../messenger";
import { log } from "../log";
import { getSettings } from "../settings";

export interface Identity {
  pushName?: string;
  phone?: string;
}

const timers = new Map<string, NodeJS.Timeout>();
const processing = new Set<string>();
/** Chat yang pesannya masuk saat bot masih menyusun balasan sebelumnya. */
const pending = new Set<string>();

/**
 * Pesan teks dari client. Beberapa chat beruntun digabung (debounce)
 * supaya bot membalas sekali seperti admin manusia.
 */
export function handleInbound(
  waId: string,
  text: string,
  identity: Identity,
  messenger: Messenger
): void {
  ensureContact(waId, identity.pushName, identity.phone);
  addMessage(waId, "user", text);
  updateContact(waId, { last_inbound_at: now(), followup_sent: 0 });

  const contact = getContact(waId)!;
  if (!contact.bot_enabled || !getSettings().bot.globalEnabled) {
    log(`[bot off] ${waId}: ${text}`);
    return;
  }

  const existing = timers.get(waId);
  if (existing) clearTimeout(existing);
  timers.set(
    waId,
    setTimeout(() => {
      timers.delete(waId);
      void respond(waId, messenger);
    }, CONFIG.debounceSeconds * 1000)
  );
}

export async function respond(waId: string, messenger: Messenger): Promise<void> {
  if (processing.has(waId)) {
    pending.add(waId);
    return;
  }
  processing.add(waId);
  try {
    const contact = getContact(waId);
    if (!contact || !contact.bot_enabled || !getSettings().bot.globalEnabled) return;

    const result = await think(waId, messenger);
    if (!result.text) return;

    await sendAsHuman(waId, result.text, messenger);
    addMessage(waId, "assistant", result.text);
    updateContact(waId, { last_outbound_at: now() });
    log(
      `[balas] ${waId} | tools: ${result.toolsUsed.join(", ") || "-"} | token in/out: ${result.usage.input}/${result.usage.output}`
    );
  } catch (error) {
    log("[respond] error:", String(error));
    console.error(error);
  } finally {
    processing.delete(waId);
    if (pending.delete(waId)) {
      // Ada pesan susulan yang masuk saat bot sedang membalas - balas sekalian.
      void respond(waId, messenger);
    }
  }
}

/** Kirim balasan sebagai beberapa bubble dengan indikator mengetik. */
export async function sendAsHuman(waId: string, text: string, messenger: Messenger): Promise<void> {
  for (const bubble of splitBubbles(text)) {
    const delay = typingDelay(bubble);
    if (messenger.typing) await messenger.typing(waId, delay);
    else await sleep(delay);
    await messenger.sendText(waId, bubble);
  }
}
