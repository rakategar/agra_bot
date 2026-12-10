import { formatRupiah } from "../config";
import { renderFaq, getSettings } from "../settings";
import { unitList } from "./products";

/** Pengetahuan operasional yang sering ditanya client. Masuk ke system prompt; diatur dari dashboard. */
export function faqForPrompt(): string {
  const harga = unitList()
    .map((unit) => `${unit.name}: ${formatRupiah(unit.pricePerHectare)} per hektar`)
    .join(". ");
  const extra = getSettings().ai.extraInstructions.trim();
  return [
    renderFaq(),
    harga ? `- Harga resmi saat ini: ${harga}.` : "",
    extra ? `\n### Informasi tambahan dari manajemen\n${extra}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
