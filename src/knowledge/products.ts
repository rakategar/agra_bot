import path from "path";
import { ASSET_DIR } from "../config";

export type UnitKey = "t25" | "t25p";

export interface Unit {
  key: UnitKey;
  name: string;
  /** Kata kunci yang dipakai client saat menyebut unit ini. */
  aliases: string[];
  stock: number;
  pricePerHectare: number;
  /** Foto unit yang dikirim ke client. */
  photo: string;
  /** Caption singkat yang menyertai foto. */
  photoCaption: string;
  headline: string;
  specs: Record<string, string>;
  bestFor: string;
  notes: string[];
}

export const UNITS: Record<UnitKey, Unit> = {
  t25: {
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
    notes: [
      "3 unit tersedia, bisa diterjunkan bersamaan untuk mempercepat lahan luas.",
      "Rp 200.000 per hektar.",
    ],
  },
  t25p: {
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
    notes: [
      "2 unit tersedia.",
      "Rp 250.000 per hektar.",
    ],
  },
};

export const UNIT_LIST = Object.values(UNITS);

/** Cocokkan teks bebas dari client ke salah satu unit. Mengembalikan null kalau tidak yakin. */
export function matchUnit(text: string): Unit | null {
  const normalized = text.toLowerCase().replace(/[^a-z0-9]/g, "");
  // T25P harus dicek duluan, kalau tidak "t25p" ikut kena alias "t25".
  for (const unit of [UNITS.t25p, UNITS.t25]) {
    for (const alias of unit.aliases) {
      if (normalized.includes(alias.replace(/[^a-z0-9]/g, ""))) return unit;
    }
  }
  return null;
}

export function unitSummaryForPrompt(unit: Unit): string {
  const specs = Object.entries(unit.specs)
    .map(([k, v]) => `  - ${k}: ${v}`)
    .join("\n");
  return [
    `### ${unit.name} (kode: ${unit.key})`,
    `Harga: Rp ${unit.pricePerHectare.toLocaleString("id-ID")} per hektar. Unit tersedia: ${unit.stock}.`,
    unit.headline,
    "Spesifikasi:",
    specs,
    `Cocok untuk: ${unit.bestFor}`,
  ].join("\n");
}

export const CATALOG_FOR_PROMPT = UNIT_LIST.map(unitSummaryForPrompt).join("\n\n");
