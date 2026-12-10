import { CONFIG } from "../config";
import { addMessage, followupCandidates, getContact, now, updateContact } from "../db";
import { think } from "../ai/brain";
import { FOLLOWUP_INSTRUCTION } from "../ai/persona";
import { Messenger } from "../messenger";
import { sendAsHuman } from "./inbound";
import { getSettings } from "../settings";

const CHECK_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Follow-up sekali saja kalau client tidak membalas selama CONFIG.followupHours.
 * Pesannya digenerate AI supaya nyambung dengan obrolan terakhir.
 */
export function startFollowupScheduler(messenger: Messenger): NodeJS.Timeout {
  const tick = async () => {
    if (!getSettings().bot.globalEnabled) return;
    const cutoff = now() - CONFIG.followupHours * 3_600_000;
    for (const candidate of followupCandidates(cutoff)) {
      try {
        // Tandai lebih dulu supaya tidak terkirim dua kali kalau proses lambat.
        updateContact(candidate.wa_id, { followup_sent: 1 });
        const result = await think(candidate.wa_id, messenger, FOLLOWUP_INSTRUCTION);
        if (!result.text) continue;
        await sendAsHuman(candidate.wa_id, result.text, messenger);
        addMessage(candidate.wa_id, "assistant", result.text);
        updateContact(candidate.wa_id, { last_outbound_at: now() });
        console.log(`[followup] terkirim ke ${candidate.wa_id}`);
      } catch (error) {
        console.error("[followup]", error);
      }
    }
  };
  void tick();
  return setInterval(() => void tick(), CHECK_INTERVAL_MS);
}

/** Dipakai skrip tes manual. */
export function forceFollowupCheck(waId: string): boolean {
  const contact = getContact(waId);
  return Boolean(contact && !contact.followup_sent);
}
