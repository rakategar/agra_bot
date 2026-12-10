import fs from "fs";
import path from "path";
import { ASSET_DIR, ROOT, formatRupiah } from "../config";
import { db, now } from "../db";
import { emit } from "../events";
import { bumpVersion } from "../settings";

/** Kode unit bebas (mis. "t25", "t40"). Dulu union tetap, sekarang diatur dari dashboard. */
export type UnitKey = string;

export interface Unit {
  key: UnitKey;
  name: string;
  /** Kata kunci yang dipakai client saat menyebut unit ini. */
  aliases: string[];
  stock: number;
  pricePerHectare: number;
  /** Path absolut foto unit yang dikirim ke client. */
  photo: string;
  /** Caption singkat yang menyertai foto. */
  photoCaption: string;
  headline: string;
  specs: Record<string, string>;
  bestFor: string;
  active: boolean;
  sort: number;
}

/** Data awal - hanya dipakai sekali untuk mengisi tabel products yang masih kosong. */
const SEED: Omit<Unit, "active" | "sort">[] = [
  {
    key: "t25",
    name: "DJI Agras T25",
    aliases: ["t25", "t 25", "agras t25", "t-25"],
    stock: 3,
    pricePerHectare: 200_000,
    photo: path.join(ASSET_DIR, "units", "t25.jpg"),
    photoCaption:
      "DJI Agras T25 - unit paling laris kami untuk sawit, ringkas dan bisa lepas landas di area terbatas.",
    headline:
      "Unit ringkas, cukup ditangani satu operator, ideal untuk lahan kecil sampai menengah dan blok sawit dengan akses terbatas.",
    specs: {
      "Tangki semprot": "20 liter",
      "Laju semprot": "sampai 24 liter/menit (4 nozzle)",
      "Lebar semprot": "4-7 meter (ketinggian 3 m di atas tajuk)",
      "Tangki tebar (spreader)": "35 liter, butiran 0,5-5 mm",
      "Lebar tebar": "5-8 meter",
      Baterai: "DB800 15.500 mAh 52,22V, sekali charge cepat",
      "Bobot lepas landas maks": "52 kg (semprot) / 58 kg (tebar)",
      Sensor: "radar phased array depan-belakang, binocular vision, kamera FPV",
      "Tahan angin": "6 m/s",
      Fitur: "bisa dipakai survei dan pemetaan lahan",
    },
    bestFor:
      "kebun sawit kecil-menengah, kelompok tani, lahan dengan bukaan sempit, sawah, hortikultura",
  },
  {
    key: "t25p",
    name: "DJI Agras T25P",
    aliases: ["t25p", "t 25 p", "agras t25p", "t-25p", "25p"],
    stock: 2,
    pricePerHectare: 250_000,
    photo: path.join(ASSET_DIR, "units", "t25p.jpg"),
    photoCaption:
      "DJI Agras T25P - versi upgrade dengan Spreading System 4.0 dan Safety System 3.0, aman dipakai sampai malam.",
    headline:
      "Bentuk ringkas yang bisa dilipat dengan upgrade sistem tebar dan keselamatan. Pilihan kalau butuh presisi pemupukan atau operasi malam hari.",
    specs: {
      "Tangki semprot": "20 liter",
      "Laju semprot": "16 liter/menit (2 nozzle), 24 liter/menit (4 nozzle)",
      "Lebar semprot": "4-7 meter (ketinggian 3 m di atas tajuk)",
      "Tangki tebar (spreader)": "30 liter, Spreading System 4.0 dengan screw feeder presisi",
      "Lebar tebar": "3-8 meter",
      Baterai: "DB800 15.500 mAh 52,22V",
      "Bobot lepas landas maks": "53 kg (semprot) / 60 kg (tebar)",
      Sensor: "radar gelombang milimeter (jangkauan sampai 60 m), tri-vision system, kamera FPV berwarna",
      Transmisi: "O4 dengan empat antena, sinyal lebih stabil",
      Fitur: "one-click takeoff, automatic aerial mapping, intelligent obstacle bypassing",
    },
    bestFor:
      "kebun sawit yang butuh pemupukan presisi, operasi malam hari, medan berkontur, kebun buah dan hortikultura",
  },
];

interface ProductRow {
  key: string;
  name: string;
  aliases: string;
  stock: number;
  price_per_ha: number;
  photo: string | null;
  photo_caption: string | null;
  headline: string | null;
  specs: string;
  best_for: string | null;
  active: number;
  sort: number;
}

/** Path foto disimpan relatif ke folder project supaya aman kalau folder dipindah. */
const toRel = (file: string) => (path.isAbsolute(file) ? path.relative(ROOT, file) : file);
const toAbs = (file: string | null) => (file ? path.resolve(ROOT, file) : "");

function parse<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

function fromRow(row: ProductRow): Unit {
  return {
    key: row.key,
    name: row.name,
    aliases: parse<string[]>(row.aliases, []),
    stock: row.stock,
    pricePerHectare: row.price_per_ha,
    photo: toAbs(row.photo),
    photoCaption: row.photo_caption ?? "",
    headline: row.headline ?? "",
    specs: parse<Record<string, string>>(row.specs, {}),
    bestFor: row.best_for ?? "",
    active: Boolean(row.active),
    sort: row.sort,
  };
}

const seeded = db.prepare("SELECT COUNT(*) AS n FROM products").get() as { n: number };
if (seeded.n === 0) {
  SEED.forEach((unit, index) => upsertUnitRow({ ...unit, active: true, sort: index }));
}

function upsertUnitRow(unit: Unit): void {
  db.prepare(
    `INSERT INTO products (key, name, aliases, stock, price_per_ha, photo, photo_caption, headline, specs, best_for, active, sort, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET name=excluded.name, aliases=excluded.aliases, stock=excluded.stock,
       price_per_ha=excluded.price_per_ha, photo=excluded.photo, photo_caption=excluded.photo_caption,
       headline=excluded.headline, specs=excluded.specs, best_for=excluded.best_for,
       active=excluded.active, sort=excluded.sort, updated_at=excluded.updated_at`
  ).run(
    unit.key,
    unit.name,
    JSON.stringify(unit.aliases),
    Math.max(0, Math.round(unit.stock)),
    Math.max(0, Math.round(unit.pricePerHectare)),
    unit.photo ? toRel(unit.photo) : null,
    unit.photoCaption,
    unit.headline,
    JSON.stringify(unit.specs),
    unit.bestFor,
    unit.active ? 1 : 0,
    unit.sort,
    now()
  );
}

/** Semua produk termasuk yang nonaktif (untuk dashboard). */
export function allUnits(): Unit[] {
  return (db.prepare("SELECT * FROM products ORDER BY sort, key").all() as unknown as ProductRow[]).map(
    fromRow
  );
}

/** Produk aktif yang ditawarkan bot ke client. */
export function unitList(): Unit[] {
  return allUnits().filter((unit) => unit.active);
}

export function getUnit(key: string | null | undefined): Unit | undefined {
  if (!key) return undefined;
  const row = db.prepare("SELECT * FROM products WHERE key = ?").get(key) as unknown as
    | ProductRow
    | undefined;
  return row ? fromRow(row) : undefined;
}

export function saveUnit(unit: Unit): Unit {
  upsertUnitRow(unit);
  catalogChanged();
  return getUnit(unit.key)!;
}

export function deleteUnit(key: string): void {
  db.prepare("DELETE FROM products WHERE key = ?").run(key);
  catalogChanged();
}

function catalogChanged(): void {
  bumpVersion();
  emit({ type: "catalog" });
}

/** Cocokkan teks bebas dari client ke salah satu unit. Mengembalikan null kalau tidak yakin. */
export function matchUnit(text: string): Unit | null {
  const normalized = text.toLowerCase().replace(/[^a-z0-9]/g, "");
  // Alias terpanjang dicek duluan, supaya "t25p" tidak ikut kena alias "t25".
  const candidates = unitList()
    .flatMap((unit) => [unit.key, ...unit.aliases].map((alias) => ({ unit, alias: alias.toLowerCase().replace(/[^a-z0-9]/g, "") })))
    .filter((entry) => entry.alias)
    .sort((a, b) => b.alias.length - a.alias.length);
  for (const { unit, alias } of candidates) {
    if (normalized.includes(alias)) return unit;
  }
  return null;
}

export function unitSummaryForPrompt(unit: Unit): string {
  const specs = Object.entries(unit.specs)
    .map(([k, v]) => `  - ${k}: ${v}`)
    .join("\n");
  const stok =
    unit.stock > 0
      ? `Unit tersedia: ${unit.stock}.`
      : "Unit tersedia: 0 (SEDANG PENUH - tawarkan unit lain atau catat sebagai antrean, lalu eskalasi ke admin).";
  return [
    `### ${unit.name} (kode: ${unit.key})`,
    `Harga: ${formatRupiah(unit.pricePerHectare)} per hektar. ${stok}`,
    unit.headline,
    "Spesifikasi:",
    specs,
    `Cocok untuk: ${unit.bestFor}`,
  ].join("\n");
}

export function catalogForPrompt(): string {
  const units = unitList();
  if (units.length === 0) return "(Belum ada unit aktif. Arahkan semua pertanyaan unit ke admin.)";
  const total = units.reduce((sum, unit) => sum + unit.stock, 0);
  const rincian = units.map((unit) => `${unit.stock} ${unit.name}`).join(", ");
  return [
    `Total unit siap: ${total} (${rincian}). Unit bisa diterjunkan bersamaan untuk mempercepat lahan luas.`,
    ...units.map(unitSummaryForPrompt),
  ].join("\n\n");
}

export function photoExists(unit: Unit): boolean {
  return Boolean(unit.photo) && fs.existsSync(unit.photo);
}
