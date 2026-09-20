import puppeteer, { Browser } from "puppeteer";

/** Satu instance Chromium dipakai bersama untuk semua render dokumen. */
let browserPromise: Promise<Browser> | null = null;

async function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-dev-shm-usage"],
    });
  }
  return browserPromise;
}

export async function closeRenderer(): Promise<void> {
  if (browserPromise) {
    const browser = await browserPromise;
    await browser.close();
    browserPromise = null;
  }
}

export async function renderPdf(html: string, outPath: string): Promise<string> {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    await page.setContent(html, { waitUntil: "load" });
    await page.pdf({
      path: outPath,
      format: "A4",
      printBackground: true,
      margin: { top: "0", right: "0", bottom: "0", left: "0" },
    });
  } finally {
    await page.close();
  }
  return outPath;
}

/** Render HTML jadi PNG setinggi isinya - dipakai untuk pricelist. */
export async function renderImage(html: string, outPath: string, width: number): Promise<string> {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    await page.setViewport({ width, height: 800, deviceScaleFactor: 2 });
    await page.setContent(html, { waitUntil: "load" });
    await page.screenshot({ path: outPath as `${string}.png`, fullPage: true });
  } finally {
    await page.close();
  }
  return outPath;
}
