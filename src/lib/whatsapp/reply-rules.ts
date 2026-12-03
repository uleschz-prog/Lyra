/**
 * Reglas de respuesta de Vega por conexión: a quién contesta solo y cuándo se calla.
 *
 * Los mensajes SIEMPRE se guardan (la bandeja los muestra); estas reglas solo deciden si Vega responde
 * automáticamente. Los mensajes del propio socio (su número / vegaWhatsapp) no pasan por aquí: siempre
 * hablan con Vega.
 */
import { canonicalPhone } from "@/lib/whatsapp/phone";

export type ReplyMode = "ALL" | "ALLOWLIST" | "BLOCKLIST";

export const REPLY_MODES: readonly ReplyMode[] = ["ALL", "ALLOWLIST", "BLOCKLIST"];
/** Horas permitidas para la pausa por respuesta manual (0 = desactivada). */
export const HANDOFF_OPTIONS = [0, 6, 12, 24, 72] as const;
export const DEFAULT_HANDOFF_HOURS = 12;
export const MAX_REPLY_CONTACTS = 200;
/** Cómo nace una conexión NUEVA: Vega no contesta a nadie hasta que el socio elija contactos. */
export const NEW_CONNECTION_REPLY_MODE: ReplyMode = "ALLOWLIST";

export type ReplyGateReason = "paused" | "inactive" | "chat-paused" | "not-allowed" | "blocked" | "handoff";

export type ReplyGate = { reply: true } | { reply: false; reason: ReplyGateReason };

export type ReplyGateInput = {
  /** Interruptor «Vega pausada»: `false` = pausada (recibe y guarda, pero no responde). */
  automation: boolean;
  status: string;
  replyMode: ReplyMode;
  /** Teléfonos de la lista (cualquier forma; se canonizan). */
  contacts: Iterable<string>;
  from: string;
  handoffHours: number;
  /** Último mensaje que el socio escribió a mano en este chat (eco de coexistencia). */
  lastOwnerMessageAt?: Date | null;
  now?: Date;
};

export function isReplyMode(value: unknown): value is ReplyMode {
  return typeof value === "string" && (REPLY_MODES as readonly string[]).includes(value);
}

export function isHandoffHours(value: unknown): value is (typeof HANDOFF_OPTIONS)[number] {
  return typeof value === "number" && (HANDOFF_OPTIONS as readonly number[]).includes(value);
}

export function contactSet(phones: Iterable<string>) {
  const set = new Set<string>();
  for (const phone of phones) {
    const canonical = canonicalPhone(phone);
    if (canonical) set.add(canonical);
  }
  return set;
}

/** ¿Pasa este remitente la regla del modo? (no mira pausa ni relevo). */
export function passesReplyRule(mode: ReplyMode, contacts: Iterable<string>, from: string) {
  const sender = canonicalPhone(from);
  if (!sender) return false;
  const listed = contactSet(contacts).has(sender);
  if (mode === "ALLOWLIST") return listed;
  if (mode === "BLOCKLIST") return !listed;
  return true;
}

/** ¿El socio escribió a mano hace menos de `handoffHours`? */
export function handoffActive(lastOwnerMessageAt: Date | null | undefined, handoffHours: number, now: Date = new Date()) {
  if (!lastOwnerMessageAt || handoffHours <= 0) return false;
  const elapsed = now.getTime() - lastOwnerMessageAt.getTime();
  return elapsed < handoffHours * 3_600_000;
}

/** Decisión única: ¿puede Vega responder a este mensaje? Devuelve el motivo si no. */
export function replyGate(input: ReplyGateInput): ReplyGate {
  if (input.status !== "active") return { reply: false, reason: "inactive" };
  if (!input.automation) return { reply: false, reason: "paused" };
  if (!passesReplyRule(input.replyMode, input.contacts, input.from)) {
    return { reply: false, reason: input.replyMode === "BLOCKLIST" ? "blocked" : "not-allowed" };
  }
  if (handoffActive(input.lastOwnerMessageAt, input.handoffHours, input.now)) return { reply: false, reason: "handoff" };
  return { reply: true };
}
