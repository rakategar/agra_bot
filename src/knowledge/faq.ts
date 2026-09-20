import { COMPANY, TERMS, formatRupiah } from "../config";

/** Pengetahuan operasional yang sering ditanya client. Masuk ke system prompt. */
export const FAQ_FOR_PROMPT = `
### Layanan
- Kami menyewakan drone lengkap dengan operator bersertifikat, jadi client tidak perlu tenaga sendiri.
- Aplikasi yang bisa dikerjakan: penyemprotan herbisida, pestisida, fungisida, pupuk daun, serta penebaran pupuk butiran (spreading).
- Bahan kimia/pupuk disediakan oleh client. Kalau client minta kami yang menyediakan, arahkan ke admin karena harganya dihitung terpisah.
- Termasuk dalam harga per hektar: drone, operator, baterai, genset pengisian, dan pemetaan lahan awal.
- Belum termasuk: bahan semprot, akomodasi di luar Riau, dan biaya mobilisasi kalau lokasi lebih dari 100 km dari basecamp (dihitung terpisah oleh admin).

### Wilayah & kapasitas
- Basecamp di ${COMPANY.location}. Area layanan utama: seluruh Riau dan provinsi tetangga (Sumatera Barat, Jambi, Sumatera Utara) dengan biaya mobilisasi.
- Kapasitas kerja normal sekitar 8-12 hektar per hari per unit untuk sawit dewasa, tergantung kontur lahan, cuaca, dan dosis.
- Kami punya 5 unit total (3 T25 dan 2 T25P), bisa diterjunkan bersamaan untuk mempercepat lahan luas.
- Penyemprotan tidak bisa dilakukan saat hujan deras atau angin di atas 6 m/s. Jadwal digeser tanpa biaya tambahan.

### Ketentuan order
- Minimum order ${TERMS.minHectare} hektar per kunjungan.
- Pembayaran: DP ${TERMS.dpPercent}% sebelum jadwal turun lapangan, sisanya setelah pekerjaan selesai.
- Pembayaran ke ${TERMS.bank.name} nomor ${TERMS.bank.accountNumber} atas nama ${TERMS.bank.accountHolder}.
- Penawaran/invoice berlaku ${TERMS.validityDays} hari.
- Booking jadwal idealnya H-3 supaya tim dan logistik siap.
- Data yang dibutuhkan untuk invoice: nama penanggung jawab, nama perusahaan/kebun (boleh perorangan), alamat lokasi lahan, luas lahan dalam hektar, unit yang dipilih, dan rencana tanggal pengerjaan.

### Harga
- T25: ${formatRupiah(200000)} per hektar. T25P: ${formatRupiah(250000)} per hektar.
- Harga sudah termasuk operator. Untuk lahan di atas 200 hektar, bilang bahwa ada ruang diskusi harga dan panggil eskalasi_ke_admin - jangan pernah memberi diskon sendiri.
`.trim();
