import { ADMIN_PERSON, COMPANY, CONFIG, TERMS } from "./config";
import { db, now } from "./db";
import { emit } from "./events";

/**
 * Pengaturan yang bisa diubah dari dashboard. Disimpan di tabel `settings`
 * (JSON per kunci) lalu disalin ke objek COMPANY / ADMIN_PERSON / TERMS / CONFIG,
 * sehingga semua kode lama yang membaca objek itu otomatis memakai nilai terbaru.
 */

export const DEFAULT_FAQ = `
### Layanan
- Kami menyewakan drone lengkap dengan operator bersertifikat, jadi client tidak perlu tenaga sendiri.
- Aplikasi yang bisa dikerjakan: penyemprotan herbisida, pestisida, fungisida, pupuk daun, serta penebaran pupuk butiran (spreading).
- Bahan kimia/pupuk disediakan oleh client. Kalau client minta kami yang menyediakan, arahkan ke admin karena harganya dihitung terpisah.
- Termasuk dalam harga per hektar: drone, operator, baterai, genset pengisian, dan pemetaan lahan awal.
- Belum termasuk: bahan semprot, akomodasi di luar Riau, dan biaya mobilisasi kalau lokasi lebih dari 100 km dari basecamp (dihitung terpisah oleh admin).

### Wilayah & kapasitas
- Basecamp di {LOKASI}. Area layanan utama: seluruh Riau dan provinsi tetangga (Sumatera Barat, Jambi, Sumatera Utara) dengan biaya mobilisasi.
- Kapasitas kerja normal sekitar 8-12 hektar per hari per unit untuk sawit dewasa, tergantung kontur lahan, cuaca, dan dosis.
- Penyemprotan tidak bisa dilakukan saat hujan deras atau angin di atas 6 m/s. Jadwal digeser tanpa biaya tambahan.

### Ketentuan order
- Minimum order {MIN_HA} hektar per kunjungan.
- Pembayaran: DP {DP_PERSEN}% sebelum jadwal turun lapangan, sisanya setelah pekerjaan selesai.
- Pembayaran ke {BANK} nomor {REKENING} atas nama {ATAS_NAMA}.
- Penawaran/invoice berlaku {BERLAKU_HARI} hari.
- Booking jadwal idealnya H-3 supaya tim dan logistik siap.
- Data yang dibutuhkan untuk invoice: nama penanggung jawab, nama perusahaan/kebun (boleh perorangan), alamat lokasi lahan, luas lahan dalam hektar, unit yang dipilih, dan rencana tanggal pengerjaan.

### Harga
- Harga sudah termasuk operator. Untuk lahan di atas 200 hektar, bilang bahwa ada ruang diskusi harga dan panggil eskalasi_ke_admin - jangan pernah memberi diskon sendiri.
`.trim();

export interface Settings {
  persona: { name: string; title: string };
  company: typeof COMPANY;
  terms: typeof TERMS;
  ai: {
    /** Deskripsi bebas tentang bisnis / promo / gaya yang ditambahkan ke otak AI. */
    extraInstructions: string;
    /** Pengetahuan operasional (FAQ). Mendukung placeholder {MIN_HA}, {DP_PERSEN}, dst. */
    faq: string;
  };
  bot: { globalEnabled: boolean; followupHours: number; debounceSeconds: number };
}

const DEFAULTS: Settings = {
  persona: { ...ADMIN_PERSON },
  company: { ...COMPANY },
  terms: { ...TERMS, bank: { ...TERMS.bank } },
  ai: { extraInstructions: "", faq: DEFAULT_FAQ },
  bot: {
    globalEnabled: true,
    followupHours: CONFIG.followupHours,
    debounceSeconds: CONFIG.debounceSeconds,
  },
};

let current: Settings = structuredClone(DEFAULTS);
/** Naik setiap kali katalog/pengaturan berubah - dipakai cache system prompt & pricelist. */
let version = 1;

export const settingsVersion = () => version;
export const getSettings = (): Settings => current;

function apply(): void {
  Object.assign(ADMIN_PERSON, current.persona);
  Object.assign(COMPANY, current.company);
  Object.assign(TERMS, { ...current.terms, bank: { ...current.terms.bank } });
  CONFIG.followupHours = current.bot.followupHours;
  CONFIG.debounceSeconds = current.bot.debounceSeconds;
}

export function loadSettings(): void {
  const rows = db.prepare("SELECT key, value FROM settings").all() as { key: string; value: string }[];
  const merged = structuredClone(DEFAULTS) as unknown as Record<string, Record<string, unknown>>;
  for (const row of rows) {
    if (!(row.key in merged)) continue;
    try {
      merged[row.key] = { ...merged[row.key], ...JSON.parse(row.value) };
    } catch {
      // nilai rusak diabaikan, pakai default
    }
  }
  current = merged as unknown as Settings;
  apply();
  version++;
}

/** Simpan satu bagian pengaturan (persona/company/terms/ai/bot). */
export function saveSettings<K extends keyof Settings>(key: K, value: Partial<Settings[K]>): Settings {
  const next = { ...current[key], ...value } as Settings[K];
  db.prepare(
    "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
  ).run(key, JSON.stringify(next), now());
  loadSettings();
  emit({ type: "catalog" });
  return current;
}

export function bumpVersion(): void {
  version++;
}

/** Isi placeholder FAQ dari ketentuan aktif. */
export function renderFaq(): string {
  const values: Record<string, string> = {
    LOKASI: COMPANY.location,
    MIN_HA: String(TERMS.minHectare),
    DP_PERSEN: String(TERMS.dpPercent),
    BANK: TERMS.bank.name,
    REKENING: TERMS.bank.accountNumber,
    ATAS_NAMA: TERMS.bank.accountHolder,
    BERLAKU_HARI: String(TERMS.validityDays),
  };
  return current.ai.faq.replace(/\{([A-Z_]+)\}/g, (match, key: string) => values[key] ?? match);
}

loadSettings();
