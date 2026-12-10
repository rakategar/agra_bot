import fs from "fs";
import path from "path";
import { renderPdf } from "./render";
import { ADMIN_PERSON, COMPANY, INVOICE_DIR, TERMS, formatRupiah } from "../config";
import { Contact, Order } from "../db";
import { getUnit } from "../knowledge/products";

const TEMPLATE_DIR = path.join(__dirname, "templates");

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? "-");
}

const dateId = (d = new Date()) =>
  d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });

const SATUAN = ["", "satu", "dua", "tiga", "empat", "lima", "enam", "tujuh", "delapan", "sembilan", "sepuluh", "sebelas"];

/** Terbilang sederhana untuk kwitansi. */
export function terbilang(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return "nol";
  const sisa = (value: number) => (value > 0 ? " " + terbilang(value) : "");
  if (n < 12) return SATUAN[n];
  if (n < 20) return `${terbilang(n - 10)} belas`;
  if (n < 100) return `${terbilang(Math.floor(n / 10))} puluh${sisa(n % 10)}`;
  if (n < 200) return `seratus${sisa(n - 100)}`;
  if (n < 1000) return `${terbilang(Math.floor(n / 100))} ratus${sisa(n % 100)}`;
  if (n < 2000) return `seribu${sisa(n - 1000)}`;
  if (n < 1_000_000) return `${terbilang(Math.floor(n / 1000))} ribu${sisa(n % 1000)}`;
  if (n < 1_000_000_000) return `${terbilang(Math.floor(n / 1_000_000))} juta${sisa(n % 1_000_000)}`;
  return `${terbilang(Math.floor(n / 1_000_000_000))} miliar${sisa(n % 1_000_000_000)}`;
}

function baseValues(contact: Contact, order: Order): Record<string, string> {
  const unit = getUnit(order.unit_key) ?? { name: order.unit_key ?? "-", pricePerHectare: order.harga_per_ha ?? 0 };
  const total = order.total ?? 0;
  const dp = order.dp ?? 0;
  const berlaku = new Date(Date.now() + TERMS.validityDays * 86_400_000);
  return {
    COMPANY_NAME: COMPANY.name,
    COMPANY_BUSINESS: "Jasa persewaan drone sprayer & spreader perkebunan",
    COMPANY_LOCATION: COMPANY.location,
    COMPANY_WA: COMPANY.whatsapp,
    COMPANY_EMAIL: COMPANY.email,
    COMPANY_IG: COMPANY.instagram,
    INVOICE_NO: order.invoice_no ?? "-",
    TANGGAL: dateId(),
    BERLAKU: dateId(berlaku),
    CLIENT_NAMA: contact.nama ?? contact.push_name ?? "-",
    CLIENT_PERUSAHAAN: contact.perusahaan ?? "-",
    CLIENT_KONTAK: "+" + contact.wa_id.replace("@c.us", ""),
    LOKASI: contact.lokasi ?? "-",
    JADWAL: order.jadwal ?? "menyusul, dikonfirmasi tim operasional",
    UNIT_NAME: unit.name,
    LUAS: String(order.luas_ha ?? 0),
    HARGA_HA: formatRupiah(order.harga_per_ha ?? unit.pricePerHectare),
    SUBTOTAL: formatRupiah(total),
    TOTAL: formatRupiah(total),
    DP: formatRupiah(dp),
    SISA: formatRupiah(total - dp),
    DP_PERSEN: String(TERMS.dpPercent),
    MIN_HA: String(TERMS.minHectare),
    SETTLEMENT_NOTE: TERMS.settlementNote,
    BANK_NAME: TERMS.bank.name,
    BANK_ACCOUNT: TERMS.bank.accountNumber,
    BANK_HOLDER: TERMS.bank.accountHolder,
    ADMIN_NAME: ADMIN_PERSON.name,
    ADMIN_TITLE: ADMIN_PERSON.title,
  };
}

const safeName = (invoiceNo: string) => invoiceNo.replace(/[^\w]+/g, "-");

export async function renderInvoicePdf(contact: Contact, order: Order): Promise<string> {
  const template = fs.readFileSync(path.join(TEMPLATE_DIR, "invoice.html"), "utf8");
  const html = fill(template, baseValues(contact, order));
  const out = path.join(INVOICE_DIR, `${safeName(order.invoice_no ?? "draft")}.pdf`);
  return renderPdf(html, out);
}

export async function renderReceiptPdf(contact: Contact, order: Order): Promise<string> {
  const template = fs.readFileSync(path.join(TEMPLATE_DIR, "kwitansi.html"), "utf8");
  const values = baseValues(contact, order);
  values.KWITANSI_NO = (order.invoice_no ?? "KW").replace("INV", "KW");
  values.TERBILANG = terbilang(order.dp ?? 0);
  const html = fill(template, values);
  const out = path.join(INVOICE_DIR, `${safeName(values.KWITANSI_NO)}.pdf`);
  return renderPdf(html, out);
}
