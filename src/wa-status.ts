import { emit } from "./events";

/** Status koneksi WhatsApp untuk ditampilkan di dashboard. */
export const waStatus = {
  state: "memulai" as string,
  qr: null as string | null,
  readyAt: null as number | null,
  me: null as string | null,
};

export function setWaState(state: string, extra: Partial<typeof waStatus> = {}): void {
  Object.assign(waStatus, { state, ...extra });
  emit({ type: "wa", state, qr: waStatus.qr });
}
