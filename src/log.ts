import fs from "fs";
import path from "path";
import { DATA_DIR } from "./config";

const LOG_FILE = path.join(DATA_DIR, "bot.log");

/** Log ke terminal sekaligus ke data/bot.log supaya bisa ditelusuri setelah demo. */
export function log(...parts: unknown[]): void {
  const line = parts
    .map((part) => (typeof part === "string" ? part : JSON.stringify(part)))
    .join(" ");
  const stamped = `[${new Date().toISOString()}] ${line}`;
  console.log(stamped);
  try {
    fs.appendFileSync(LOG_FILE, stamped + "\n");
  } catch {
    // log file opsional, jangan sampai menggagalkan bot
  }
}
