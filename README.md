# Putri — Chatbot WhatsApp PT Moratano Agro Nusantara

Bot admin otomatis untuk melayani calon client jasa sewa drone sprayer sawit.
Balasan 100% berbasis NLP (Claude Haiku 4.5) dengan persona admin bernama **Putri** —
bukan bot menu/keyword. Bot bisa mengirim **foto unit**, menghitung estimasi,
menerbitkan **invoice PDF**, menerima bukti transfer, dan mengirim **kwitansi**
setelah admin manusia mengonfirmasi pembayaran.

## Jalankan

```bash
npm install
cp .env.example .env     # isi ANTHROPIC_API_KEY dan ADMIN_NUMBER
npm run dev              # scan QR yang muncul di terminal
```

Sekali scan, sesi tersimpan di `data/wwebjs_auth` — tidak perlu scan ulang.

> Pakai **nomor WhatsApp khusus** untuk bot, jangan nomor utama perusahaan.
> whatsapp-web.js adalah client tidak resmi, ada risiko nomor dibatasi WhatsApp.

### Menguji tanpa WhatsApp

```bash
npm run sim                                   # chat interaktif di terminal
npm run flow -- "halo mau sewa drone" "!/list"   # skenario non-interaktif
```

Di kedua mode: awali pesan dengan `!` untuk berperan sebagai admin
(`!/list`, `!/ok INV/MAN/202609/001`), dan `!bukti` untuk mensimulasikan
client mengirim foto bukti transfer.

## Alur bot

1. **Tanya-jawab** — Putri menggali lokasi, luas lahan, dan jenis aplikasi.
2. **Pricelist** — saat client minta daftar harga/brosur/penawaran atau bertanya
   harga secara umum, bot mengirim **gambar pricelist** (foto kedua unit, harga per
   hektar, spesifikasi ringkas, ketentuan) lewat tool `kirim_pricelist`, lalu langsung
   menggali luas lahan dan lokasi. Gambar dirender otomatis dari
   `src/doc/templates/pricelist.html` + data di `src/knowledge/products.ts`, di-cache di
   `data/pricelist.png`, dan dibuat ulang sendiri begitu harga, spesifikasi, foto, atau
   templatenya berubah.
3. **Foto unit** — kalau client hanya minta lihat drone, bot mengirim foto
   dari `assets/units/` lewat tool `kirim_foto_unit` (satu unit atau keduanya),
   lalu menjelaskan singkat lewat teks.
4. **Estimasi** — dihitung lewat tool, bukan dikarang model.
5. **Invoice** — setelah deal, bot cek kelengkapan data. Yang kurang ditanyakan
   sendiri oleh Putri, lalu invoice PDF dikirim ke client + tembusan ke admin.
6. **Pembayaran** — client kirim foto bukti transfer → diteruskan ke admin human
   → admin balas `/ok <no invoice>` → bot mengirim kwitansi PDF ke client.
7. **Follow-up** — kalau client diam 3 jam, bot mengirim satu pesan susulan
   (hanya sekali per lead) yang nyambung dengan obrolan terakhir.
8. **Take over** — admin bisa mematikan bot untuk nomor tertentu kapan saja.

## Perintah admin (dikirim dari nomor `ADMIN_NUMBER`)

| Perintah | Fungsi |
|---|---|
| `/list` | daftar lead terbaru + statusnya |
| `/info 628xx` | detail satu client |
| `/off 628xx` | matikan bot untuk client itu (admin ambil alih) |
| `/on 628xx` | nyalakan bot lagi |
| `/ok INV/MAN/202609/001` | konfirmasi pembayaran, bot kirim kwitansi ke client |
| `/help` | bantuan |

Lead baru, invoice terkirim, bukti transfer, dan permintaan eskalasi otomatis
dikirim ke nomor admin.

## Yang gampang diubah

| Mau ubah apa | File |
|---|---|
| Harga, jumlah unit, spesifikasi, caption foto | `src/knowledge/products.ts` |
| Foto unit | `assets/units/t25.jpg`, `assets/units/t25p.jpg` |
| FAQ operasional (cakupan layanan, area, kapasitas) | `src/knowledge/faq.ts` |
| Gaya bicara, batasan topik, SOP alur | `src/ai/persona.ts` |
| Rekening, DP, minimum hektar, data perusahaan | `src/config.ts` |
| Tampilan invoice, kwitansi & pricelist | `src/doc/templates/*.html` |
| Model AI, nomor admin, jeda follow-up | `.env` |

## Catatan teknis

- Database: SQLite bawaan Node (`node:sqlite`) di `data/moratano.db` — tanpa server, tanpa build native.
- PDF dirender dengan Chromium bawaan puppeteer (ikut terpasang bersama whatsapp-web.js).
- Riwayat chat 24 pesan terakhir dikirim ke model tiap balasan; system prompt di-cache
  (`cache_control`) supaya biaya token turun. Biaya per lead di Haiku 4.5 sangat kecil
  (lihat log `token in/out` tiap balasan).
- Bot hanya melayani chat pribadi. Grup, channel, dan status diabaikan.
- WhatsApp kini memberi sebagian chat pribadi ID format baru `123@lid`. Bot menerimanya
  dan menukarnya ke ID nomor telepon (`628xx@c.us`) lewat `getContactLidAndPhone()`.
- `src/wa-page.ts` berisi tambalan untuk whatsapp-web.js 1.34.7 di atas WhatsApp Web
  2.3000.104x: pengiriman media (foto, pricelist, PDF), tanda dibaca, dan indikator
  mengetik. Tanpa tambalan itu semua media gagal terkirim walau teks jalan normal.
  Hapus tambalan kalau suatu saat whatsapp-web.js sudah memperbaikinya sendiri.
- Semua pesan masuk dan alasan pengabaian tercatat di `data/bot.log` — file pertama yang
  dilihat kalau bot terasa tidak membalas.

## Keamanan

API key Anthropic sempat ditulis di dokumen PRD. **Rotate key itu** di
console.anthropic.com sebelum demo, lalu isi yang baru di `.env`.
`.env`, folder `data/`, dan file `.docx` sudah masuk `.gitignore`.
