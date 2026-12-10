import fs from "fs";
import path from "path";
import { COMPANY, DATA_DIR, TERMS, formatRupiah } from "../config";
import { Unit, unitList } from "../knowledge/products";
import { settingsVersion } from "../settings";
import { renderImage } from "./render";

const TEMPLATE = path.join(__dirname, "templates", "pricelist.html");
const OUTPUT = path.join(DATA_DIR, "pricelist.png");

/** Foto unit disisipkan sebagai data URI supaya pricelist jadi satu gambar utuh. */
function imageDataUri(filePath: string): string {
  if (!filePath) return "";
  try {
    const extension = path.extname(filePath).replace(".", "") || "jpeg";
    const mime = extension === "png" ? "image/png" : "image/jpeg";
    return `data:${mime};base64,${fs.readFileSync(filePath).toString("base64")}`;
  } catch {
    return "";
  }
}

/** Ambil beberapa spesifikasi paling relevan untuk calon client sawit. */
const HIGHLIGHT_KEYS = ["Tangki semprot", "Lebar semprot", "Tangki tebar (spreader)", "Sensor"];

function card(unit: Unit): string {
  const specs = HIGHLIGHT_KEYS.filter((key) => unit.specs[key])
    .map((key) => `<div><b>${key}:</b> ${unit.specs[key]}</div>`)
    .join("");
  return `
    <div class="card">
      <img src="${imageDataUri(unit.photo)}" alt="${unit.name}" />
      <div class="body">
        <h3>${unit.name}</h3>
        <div class="stock">${unit.stock} unit tersedia</div>
        <div class="price">${formatRupiah(unit.pricePerHectare)} <span>/ hektar</span></div>
        <div class="specs">${specs}</div>
        <div class="best">Cocok untuk: ${unit.bestFor}</div>
      </div>
    </div>`;
}

/**
 * Render pricelist jadi satu gambar PNG (langsung tampil di WhatsApp).
 * Hasilnya di-cache; dibuat ulang otomatis kalau template, data produk, atau foto berubah.
 */
let renderedVersion = -1;

export async function getPricelistImage(): Promise<string> {
  const version = settingsVersion();
  if (renderedVersion === version && fs.existsSync(OUTPUT)) return OUTPUT;
  const UNIT_LIST = unitList();

  const periode = new Date().toLocaleDateString("id-ID", { month: "long", year: "numeric" });
  const html = fs
    .readFileSync(TEMPLATE, "utf8")
    .replace(/\{\{CARDS\}\}/g, UNIT_LIST.map(card).join(""))
    .replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
      const values: Record<string, string> = {
        COMPANY_NAME: COMPANY.name,
        COMPANY_WA: COMPANY.whatsapp,
        COMPANY_IG: COMPANY.instagram,
        COMPANY_EMAIL: COMPANY.email,
        COMPANY_LOCATION: COMPANY.location,
        PERIODE: periode,
        MIN_HA: String(TERMS.minHectare),
        DP_PERSEN: String(TERMS.dpPercent),
        TOTAL_UNIT: String(UNIT_LIST.reduce((sum, unit) => sum + unit.stock, 0)),
      };
      return values[key] ?? "-";
    });

  const out = await renderImage(html, OUTPUT, 1000);
  renderedVersion = version;
  return out;
}
