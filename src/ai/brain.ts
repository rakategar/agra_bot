import Anthropic from "@anthropic-ai/sdk";
import { CONFIG } from "../config";
import { addMessage, history } from "../db";
import { Messenger } from "../messenger";
import { SYSTEM_PROMPT } from "./persona";
import { TOOL_DEFS, runTool } from "./tools";

const client = new Anthropic({ apiKey: CONFIG.anthropicApiKey });

const MAX_TOOL_ROUNDS = 4;

/** Catatan aksi tool yang disimpan ke riwayat supaya Putri ingat apa yang sudah dia lakukan. */
const TOOL_NOTE: Record<string, (input: Record<string, unknown>) => string> = {
  kirim_foto_unit: (input) => `(mengirim foto unit: ${String(input.unit)})`,
  buat_invoice: () => "(mengirim file invoice PDF ke client)",
  eskalasi_ke_admin: () => "(meneruskan ke admin senior)",
};

/**
 * Riwayat dari database dirapikan dulu: Claude menolak percakapan yang diawali
 * giliran assistant, dan catatan aksi tool bisa membuat dua pesan assistant beruntun.
 */
function normalizeHistory(
  rows: { role: "user" | "assistant"; body: string }[]
): Anthropic.MessageParam[] {
  const trimmed = [...rows];
  while (trimmed.length > 0 && trimmed[0].role === "assistant") trimmed.shift();

  const merged: Anthropic.MessageParam[] = [];
  for (const row of trimmed) {
    const last = merged[merged.length - 1];
    if (last && last.role === row.role && typeof last.content === "string") {
      last.content = `${last.content}\n${row.body}`;
    } else {
      merged.push({ role: row.role, content: row.body });
    }
  }
  return merged;
}

export interface BrainResult {
  text: string;
  toolsUsed: string[];
  usage: { input: number; output: number };
}

/**
 * Menyusun balasan Putri untuk satu client.
 * Riwayat diambil dari database; tool dieksekusi lokal dan efeknya
 * (foto, PDF, notifikasi admin) langsung dikirim lewat messenger.
 */
export async function think(
  waId: string,
  messenger: Messenger,
  extraInstruction?: string
): Promise<BrainResult> {
  const messages: Anthropic.MessageParam[] = normalizeHistory(history(waId));

  if (messages.length === 0 || messages[messages.length - 1].role === "assistant") {
    // Follow-up atau pembuka: tetap butuh giliran user agar API menerima percakapan.
    messages.push({ role: "user", content: extraInstruction ?? "(client belum membalas)" });
  } else if (extraInstruction) {
    messages.push({ role: "user", content: extraInstruction });
  }

  const toolsUsed: string[] = [];
  let usageIn = 0;
  let usageOut = 0;
  let finalText = "";

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const response: Anthropic.Message = await client.messages.create({
      model: CONFIG.model,
      max_tokens: 700,
      system: [
        { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
      ],
      tools: extraInstruction ? [] : TOOL_DEFS,
      messages,
    });

    usageIn += response.usage.input_tokens;
    usageOut += response.usage.output_tokens;

    finalText = response.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("\n")
      .trim();

    const toolUses = response.content.filter(
      (block): block is Anthropic.ToolUseBlock => block.type === "tool_use"
    );
    if (response.stop_reason !== "tool_use" || toolUses.length === 0) break;

    messages.push({ role: "assistant", content: response.content });

    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const toolUse of toolUses) {
      toolsUsed.push(toolUse.name);
      const input = (toolUse.input ?? {}) as Record<string, unknown>;
      let output: string;
      try {
        output = await runTool(toolUse.name, input, { waId, messenger });
      } catch (error) {
        console.error(`[tool ${toolUse.name}]`, error);
        output = JSON.stringify({
          error: "gagal dijalankan",
          instruksi: "Minta maaf singkat dan bilang akan dibantu tim, jangan sebut error teknis.",
        });
      }
      const note = TOOL_NOTE[toolUse.name];
      if (note) addMessage(waId, "assistant", note(input));
      results.push({ type: "tool_result", tool_use_id: toolUse.id, content: output });
    }
    messages.push({ role: "user", content: results });
  }

  return {
    text: finalText,
    toolsUsed,
    usage: { input: usageIn, output: usageOut },
  };
}
