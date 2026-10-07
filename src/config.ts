import path from "path";
import fs from "fs";
import dotenv from "dotenv";

dotenv.config();

export const ROOT = path.resolve(__dirname, "..");
export const DATA_DIR = path.join(ROOT, "data");
export const INVOICE_DIR = path.join(DATA_DIR, "invoices");
export const PAYMENT_DIR = path.join(DATA_DIR, "payments");
export const ASSET_DIR = path.join(ROOT, "assets");

for (const dir of [DATA_DIR, INVOICE_DIR, PAYMENT_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

function env(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined) throw new Error(`Env ${name} belum diisi. Lihat .env.example`);
  return value;
}

export const CONFIG = {
  anthropicApiKey: env("ANTHROPIC_API_KEY", ""),
  model: env("CLAUDE_MODEL", "claude-haiku-4-5"),
  adminNumber: env("ADMIN_NUMBER", "6282160834691"),
  followupHours: Number(env("FOLLOWUP_HOURS", "3")),
  debounceSeconds: Number(env("DEBOUNCE_SECONDS", "6")),
  dbPath: path.join(DATA_DIR, "moratano.db"),
};

export const ADMIN_WA_ID = `${CONFIG.adminNumber}@c.us`;

/** Data perusahaan - dipakai di system prompt, invoice, dan kwitansi. */
export const COMPANY = {
  name: "PT Moratano Agro Nusantara",
  shortName: "Moratano",
  business: "jasa persewaan drone sprayer & spreader untuk perkebunan kelapa sawit",
  location: "Riau, Indonesia",
  instagram: "moratano.id",
  email: "office@moratano.com",
  whatsapp: "+62 823-1092-1932",
};

/** Identitas admin yang melayani client - dipakai di persona, invoice, penagihan, dan kwitansi. */
export const ADMIN_PERSON = {
  name: "Dede",
  title: "Business Growth Manager",
};

/** Ketentuan komersial. Ubah di sini kalau term berubah - tidak ada harga hardcode di tempat lain. */
export const TERMS = {
  minHectare: 10,
  dpPercent: 50,
  /** Pelunasan setelah pekerjaan selesai. */
  settlementNote: "Pelunasan 50% dibayarkan setelah pekerjaan penyemprotan selesai dan diserahterimakan.",
  bank: {
    name: "Bank BNI",
    accountNumber: "20232764704",
    accountHolder: "Dede Darmawan",
  },
  validityDays: 7,
};

export function formatRupiah(value: number): string {
  return "Rp " + Math.round(value).toLocaleString("id-ID");
}
