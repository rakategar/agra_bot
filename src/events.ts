import { EventEmitter } from "events";

/**
 * Bus event internal. Database & koneksi WhatsApp memancarkan event di sini,
 * dashboard meneruskannya ke browser lewat Server-Sent Events (inbox realtime).
 */
export const bus = new EventEmitter();
bus.setMaxListeners(100);

export type BusEvent =
  | { type: "message"; wa_id: string; id: number; role: string; source: string; body: string; created_at: number }
  | { type: "contact"; wa_id: string }
  | { type: "contact_removed"; wa_id: string }
  | { type: "order"; wa_id: string; id: number }
  | { type: "wa"; state: string; qr?: string | null }
  | { type: "typing"; wa_id: string; on: boolean }
  | { type: "catalog" };

export function emit(event: BusEvent): void {
  bus.emit("event", event);
}
