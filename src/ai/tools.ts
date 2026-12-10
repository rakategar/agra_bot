import Anthropic from "@anthropic-ai/sdk";
import { ADMIN_PERSON, TERMS, formatRupiah } from "../config";
import {
  createOrder,
  ensureContact,
  latestOrder,
  nextInvoiceNumber,
  Order,
  updateContact,
  updateOrder,
} from "../db";
import { renderInvoicePdf } from "../doc/invoice";
import { getPricelistImage } from "../doc/pricelist";
import { Unit, getUnit, matchUnit, unitList } from "../knowledge/products";
import { Messenger, sleep } from "../messenger";
import { notifyInvoice, notifyEscalation, notifyNewLead } from "../flow/notify";

export interface ToolContext {
  waId: string;
  messenger: Messenger;
}

/** Definisi tool dibangun dari katalog aktif supaya pilihan unit selalu sesuai dashboard. */
export function getToolDefs(): Anthropic.Tool[] {
  const keys = unitList().map((unit) => unit.key);
  const unitEnum = keys.length ? keys : ["-"];
  return [
  {
    name: "kirim_pricelist",
    description:
      "Kirim daftar harga resmi berupa gambar (berisi foto kedua unit, harga per hektar, dan ketentuan singkat). Panggil saat client minta pricelist, daftar harga, brosur, katalog, penawaran, rincian harga, atau bertanya harga secara umum tanpa menyebut luas lahan. Gambar langsung terkirim ke chat client.",
    input_schema: {
      type: "object",
      properties: {
        sertakan_foto_unit: {
          type: "boolean",
          description:
            "Kirim juga foto masing-masing unit secara terpisah. Default false karena pricelist sudah memuat fotonya. Isi true kalau client memang minta foto unit juga.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "kirim_foto_unit",
    description:
      "Kirim foto drone saja ke client. Panggil saat client minta lihat drone/foto/gambar/penampakan unit tertentu. Kalau client meminta harga atau pricelist, pakai kirim_pricelist. Foto langsung terkirim ke chat client, jadi setelah ini cukup lanjutkan penjelasan singkat.",
    input_schema: {
      type: "object",
      properties: {
        unit: {
          type: "string",
          enum: [...unitEnum, "semua"],
          description: "Unit yang fotonya dikirim. Pakai 'semua' kalau client belum menentukan pilihan.",
        },
      },
      required: ["unit"],
      additionalProperties: false,
    },
  },
  {
    name: "simpan_data_client",
    description:
      "Simpan atau perbarui data calon client dan rencana ordernya. Panggil setiap kali kamu mendapat informasi baru (nama, perusahaan, lokasi, luas lahan, unit pilihan, rencana tanggal). Kirim hanya field yang kamu ketahui.",
    input_schema: {
      type: "object",
      properties: {
        nama: { type: "string", description: "Nama penanggung jawab" },
        perusahaan: { type: "string", description: "Nama perusahaan/kebun, boleh 'Perorangan'" },
        lokasi: { type: "string", description: "Alamat atau lokasi lahan" },
        luas_ha: { type: "number", description: "Luas lahan dalam hektar" },
        unit: { type: "string", enum: unitEnum, description: "Kode unit yang dipilih client" },
        jadwal: { type: "string", description: "Rencana tanggal pengerjaan, apa adanya dari client" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "hitung_estimasi",
    description:
      "Hitung estimasi biaya berdasarkan unit dan luas lahan. Selalu pakai tool ini untuk angka, jangan menghitung sendiri.",
    input_schema: {
      type: "object",
      properties: {
        unit: { type: "string", enum: unitEnum },
        luas_ha: { type: "number" },
      },
      required: ["unit", "luas_ha"],
      additionalProperties: false,
    },
  },
  {
    name: "buat_invoice",
    description:
      "Buat dan kirim invoice PDF ke client. Panggil hanya setelah client setuju untuk order. Kalau ada data yang belum lengkap, tool akan mengembalikan daftar data yang kurang supaya kamu menanyakannya ke client.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "eskalasi_ke_admin",
    description:
      "Teruskan ke admin senior. Pakai kalau client minta bicara dengan orang lain, menawar harga, minta hal di luar ketentuan, komplain, atau kamu tidak punya datanya.",
    input_schema: {
      type: "object",
      properties: {
        alasan: { type: "string" },
        ringkasan: { type: "string", description: "Ringkasan singkat kebutuhan client" },
      },
      required: ["alasan", "ringkasan"],
      additionalProperties: false,
    },
  },
];
}

function currentOrder(waId: string): Order {
  const order = latestOrder(waId);
  if (order && ["draft", "menunggu_invoice"].includes(order.status)) return order;
  if (order && order.status === "invoiced") return order;
  return createOrder(waId, { status: "draft" });
}

function recalc(order: Order): Order {
  if (!order.unit_key || !order.luas_ha) return order;
  const unit = getUnit(order.unit_key);
  if (!unit) return order;
  const total = Math.round(unit.pricePerHectare * order.luas_ha);
  return updateOrder(order.id, {
    harga_per_ha: unit.pricePerHectare,
    total,
    dp: Math.round((total * TERMS.dpPercent) / 100),
  });
}

async function sendUnitPhoto(ctx: ToolContext, unit: Unit): Promise<void> {
  if (!unit.photo) {
    await ctx.messenger.sendText(ctx.waId, unit.photoCaption || unit.name);
    return;
  }
  await ctx.messenger.sendImage(ctx.waId, unit.photo, unit.photoCaption);
}

export async function runTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ToolContext
): Promise<string> {
  const contact = ensureContact(ctx.waId);

  switch (name) {
    case "kirim_pricelist": {
      const pricelist = await getPricelistImage();
      const daftar = unitList().map(
        (unit) => `${unit.name} ${formatRupiah(unit.pricePerHectare)}/ha`
      ).join(", ");
      await ctx.messenger.sendImage(
        ctx.waId,
        pricelist,
        `Daftar harga sewa drone ${new Date().toLocaleDateString("id-ID", {
          month: "long",
          year: "numeric",
        })} - ${daftar}. Harga sudah termasuk operator.`
      );
      if (input.sertakan_foto_unit === true) {
        for (const unit of unitList()) {
          await sleep(1200);
          await sendUnitPhoto(ctx, unit);
        }
      }
      return JSON.stringify({
        status: "terkirim",
        isi_pricelist: daftar,
        instruksi:
          "Gambar pricelist sudah masuk ke chat client. JANGAN menyalin ulang isi pricelist dalam bentuk teks. Cukup satu kalimat pengantar, lalu tanyakan luas lahan dan lokasinya supaya bisa dihitung estimasi totalnya.",
      });
    }

    case "kirim_foto_unit": {
      const pick = String(input.unit ?? "semua");
      const fallback = unitList()[0];
      const picked = getUnit(pick) ?? matchUnit(pick) ?? fallback;
      const units = pick === "semua" ? unitList() : picked ? [picked] : [];
      for (const [index, unit] of units.entries()) {
        if (index > 0) await sleep(1200);
        await sendUnitPhoto(ctx, unit);
      }
      return JSON.stringify({
        status: "terkirim",
        unit: units.map((u) => u.name),
        catatan:
          "Foto sudah masuk ke chat client. Lanjutkan dengan penjelasan singkat 1-2 kalimat, jangan mendeskripsikan ulang isi fotonya.",
      });
    }

    case "simpan_data_client": {
      const patch: Record<string, unknown> = {};
      if (input.nama) patch.nama = String(input.nama);
      if (input.perusahaan) patch.perusahaan = String(input.perusahaan);
      if (input.lokasi) patch.lokasi = String(input.lokasi);
      if (Object.keys(patch).length) updateContact(ctx.waId, patch);

      let order = currentOrder(ctx.waId);
      const orderPatch: Partial<Order> = {};
      if (input.unit) orderPatch.unit_key = String(input.unit);
      if (typeof input.luas_ha === "number") orderPatch.luas_ha = input.luas_ha;
      if (input.jadwal) orderPatch.jadwal = String(input.jadwal);
      if (Object.keys(orderPatch).length) order = recalc(updateOrder(order.id, orderPatch));

      const fresh = ensureContact(ctx.waId);
      if (fresh.nama || fresh.lokasi || order.luas_ha) {
        await notifyNewLead(ctx.messenger, fresh, order);
      }
      const kurang = missingFields(fresh, order);
      return JSON.stringify({ status: "tersimpan", data_yang_masih_kurang: kurang });
    }

    case "hitung_estimasi": {
      const unit = getUnit(String(input.unit)) ?? matchUnit(String(input.unit)) ?? unitList()[0];
      if (!unit) return JSON.stringify({ error: "unit tidak tersedia, eskalasi ke admin" });
      const luas = Number(input.luas_ha ?? 0);
      if (!luas || luas <= 0) return JSON.stringify({ error: "luas_ha harus lebih dari 0" });
      const total = Math.round(unit.pricePerHectare * luas);
      const dp = Math.round((total * TERMS.dpPercent) / 100);
      return JSON.stringify({
        unit: unit.name,
        luas_ha: luas,
        harga_per_ha: formatRupiah(unit.pricePerHectare),
        total: formatRupiah(total),
        dp: `${formatRupiah(dp)} (${TERMS.dpPercent}%)`,
        sisa_pelunasan: formatRupiah(total - dp),
        di_bawah_minimum:
          luas < TERMS.minHectare
            ? `Luas di bawah minimum ${TERMS.minHectare} ha. Sampaikan baik-baik bahwa minimum order ${TERMS.minHectare} ha per kunjungan.`
            : null,
        estimasi_hari_kerja: Math.max(1, Math.ceil(luas / 10)),
      });
    }

    case "buat_invoice": {
      let order = recalc(currentOrder(ctx.waId));
      const kurang = missingFields(contact, order);
      if (kurang.length > 0) {
        return JSON.stringify({
          status: "data_kurang",
          data_yang_kurang: kurang,
          instruksi:
            "Tanyakan data yang kurang ke client dengan santai, maksimal dua pertanyaan dalam satu pesan, lalu panggil simpan_data_client dan ulangi buat_invoice.",
        });
      }
      if (!order.invoice_no) {
        order = updateOrder(order.id, { invoice_no: nextInvoiceNumber() });
      }
      const pdfPath = await renderInvoicePdf(contact, order);
      order = updateOrder(order.id, { invoice_path: pdfPath, status: "invoiced" });
      updateContact(ctx.waId, { stage: "invoice" });

      await ctx.messenger.sendDocument(
        ctx.waId,
        pdfPath,
        `Invoice ${order.invoice_no} - ${formatRupiah(order.total ?? 0)} (PIC: ${ADMIN_PERSON.name}, ${ADMIN_PERSON.title})`
      );
      await notifyInvoice(ctx.messenger, contact, order, pdfPath);

      return JSON.stringify({
        status: "invoice_terkirim",
        invoice_no: order.invoice_no,
        total: formatRupiah(order.total ?? 0),
        dp: formatRupiah(order.dp ?? 0),
        rekening: `${TERMS.bank.name} ${TERMS.bank.accountNumber} a.n. ${TERMS.bank.accountHolder}`,
        instruksi:
          `PDF invoice sudah terkirim ke client atas nama ${ADMIN_PERSON.name} (${ADMIN_PERSON.title}). Sampaikan nominal DP dan rekening tujuan, lalu minta client kirim foto bukti transfer ke chat ini.`,
      });
    }

    case "eskalasi_ke_admin": {
      await notifyEscalation(
        ctx.messenger,
        contact,
        String(input.alasan ?? "-"),
        String(input.ringkasan ?? "-")
      );
      return JSON.stringify({
        status: "diteruskan",
        instruksi:
          "Sampaikan ke client bahwa kamu sedang cek ke tim dan akan kabari lagi sebentar lagi. Jangan menjanjikan angka apa pun.",
      });
    }

    default:
      return JSON.stringify({ error: `Tool ${name} tidak dikenal` });
  }
}

/** Data wajib untuk menerbitkan invoice. */
export function missingFields(
  contact: { nama: string | null; lokasi: string | null },
  order: Order
): string[] {
  const kurang: string[] = [];
  if (!contact.nama) kurang.push("nama penanggung jawab");
  if (!contact.lokasi) kurang.push("lokasi lahan");
  if (!order.luas_ha) kurang.push("luas lahan dalam hektar");
  if (!order.unit_key)
    kurang.push(`unit yang dipilih (${unitList().map((unit) => unit.name).join(" / ")})`);
  if (!order.jadwal) kurang.push("rencana tanggal pengerjaan");
  return kurang;
}
