import { describe, expect, it } from "vitest";

import { parseMetaEchoes } from "@/lib/whatsapp/parse";
import {
  handoffActive,
  HANDOFF_OPTIONS,
  isHandoffHours,
  isReplyMode,
  NEW_CONNECTION_REPLY_MODE,
  passesReplyRule,
  replyGate,
  type ReplyGateInput,
} from "@/lib/whatsapp/reply-rules";

const WIFE = "527711364208";
const base: ReplyGateInput = {
  automation: true,
  status: "active",
  replyMode: "ALL",
  contacts: [],
  from: "5215500000001",
  handoffHours: 12,
};
const now = new Date("2026-12-02T18:00:00Z");
const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);

describe("regla por modo", () => {
  it("ALL responde a cualquiera, con o sin lista", () => {
    expect(passesReplyRule("ALL", [], "5215500000001")).toBe(true);
    expect(passesReplyRule("ALL", [WIFE], WIFE)).toBe(true);
  });

  it("ALLOWLIST solo responde a los de la lista (lista vacía = nadie)", () => {
    expect(passesReplyRule("ALLOWLIST", [], "5215500000001")).toBe(false);
    expect(passesReplyRule("ALLOWLIST", [WIFE], WIFE)).toBe(true);
    expect(passesReplyRule("ALLOWLIST", [WIFE], "5215500000001")).toBe(false);
  });

  it("BLOCKLIST responde a todos menos a los de la lista (lista vacía = todos)", () => {
    expect(passesReplyRule("BLOCKLIST", [], "5215500000001")).toBe(true);
    expect(passesReplyRule("BLOCKLIST", [WIFE], WIFE)).toBe(false);
    expect(passesReplyRule("BLOCKLIST", [WIFE], "5215500000001")).toBe(true);
  });

  it("el prefijo 521/52 de México no rompe la coincidencia, en ninguna dirección", () => {
    // Lista guardada como 52 + 10; Meta manda el wa_id viejo 521 + 10.
    expect(passesReplyRule("ALLOWLIST", [WIFE], "5217711364208")).toBe(true);
    expect(passesReplyRule("BLOCKLIST", [WIFE], "5217711364208")).toBe(false);
    // Lista guardada con el 521 (datos viejos); Meta manda 52 + 10.
    expect(passesReplyRule("ALLOWLIST", ["5217711364208"], WIFE)).toBe(true);
    expect(passesReplyRule("BLOCKLIST", ["5217711364208"], WIFE)).toBe(false);
  });

  it("un remitente ilegible nunca pasa", () => {
    expect(passesReplyRule("ALL", [], "")).toBe(false);
  });
});

describe("decisión de Vega (replyGate)", () => {
  it("conexión existente en ALL: responde como antes", () => {
    expect(replyGate({ ...base, now })).toEqual({ reply: true });
  });

  it("pausa: recibe pero no responde, aun en modo ALL", () => {
    expect(replyGate({ ...base, automation: false, now })).toEqual({ reply: false, reason: "paused" });
  });

  it("conexión inactiva no responde", () => {
    expect(replyGate({ ...base, status: "error", now })).toEqual({ reply: false, reason: "inactive" });
  });

  it("explica por qué no responde según el modo", () => {
    expect(replyGate({ ...base, replyMode: "ALLOWLIST", now })).toEqual({ reply: false, reason: "not-allowed" });
    expect(replyGate({ ...base, replyMode: "BLOCKLIST", contacts: ["5215500000001"], now })).toEqual({ reply: false, reason: "blocked" });
  });

  it("relevo: si el socio escribió a mano hace poco, Vega se calla aunque el contacto esté permitido", () => {
    const allowed = { ...base, replyMode: "ALLOWLIST" as const, contacts: [WIFE], from: "5217711364208", now };
    expect(replyGate(allowed)).toEqual({ reply: true });
    expect(replyGate({ ...allowed, lastOwnerMessageAt: hoursAgo(2) })).toEqual({ reply: false, reason: "handoff" });
    expect(replyGate({ ...allowed, lastOwnerMessageAt: hoursAgo(13) })).toEqual({ reply: true });
  });

  it("la pausa y la regla pesan más que el relevo", () => {
    expect(replyGate({ ...base, automation: false, lastOwnerMessageAt: hoursAgo(1), now }).reply).toBe(false);
    expect(replyGate({ ...base, replyMode: "ALLOWLIST", lastOwnerMessageAt: hoursAgo(1), now })).toEqual({ reply: false, reason: "not-allowed" });
  });
});

describe("relevo por respuesta manual", () => {
  it("respeta las horas configuradas y 0 lo desactiva", () => {
    expect(handoffActive(hoursAgo(5), 6, now)).toBe(true);
    expect(handoffActive(hoursAgo(6), 6, now)).toBe(false);
    expect(handoffActive(hoursAgo(1), 0, now)).toBe(false);
    expect(handoffActive(null, 12, now)).toBe(false);
  });
});

describe("valores válidos y defaults", () => {
  it("las conexiones nuevas nacen en ALLOWLIST (Vega no responde a nadie hasta elegir contactos)", () => {
    expect(NEW_CONNECTION_REPLY_MODE).toBe("ALLOWLIST");
  });

  it("valida modo y horas", () => {
    expect(isReplyMode("ALL")).toBe(true);
    expect(isReplyMode("NONE")).toBe(false);
    expect(isReplyMode(undefined)).toBe(false);
    for (const hours of HANDOFF_OPTIONS) expect(isHandoffHours(hours)).toBe(true);
    expect(isHandoffHours(5)).toBe(false);
    expect(isHandoffHours("12")).toBe(false);
  });
});

describe("ecos de coexistencia (smb_message_echoes)", () => {
  const payload = {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "WABA",
        changes: [
          {
            field: "smb_message_echoes",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: "5217711364208", phone_number_id: "1385032454686423" },
              message_echoes: [
                { from: "5217711364208", to: "5215500000001", id: "wamid.E1", timestamp: "1", type: "text", text: { body: "Ya voy para allá" } },
                { from: "5217711364208", to: "5215500000002", id: "wamid.E2", timestamp: "2", type: "image", image: { id: "i" } },
                { from: "5217711364208", to_user_id: "BSUID", id: "wamid.E3", timestamp: "3", type: "text", text: { body: "sin teléfono" } },
              ],
            },
          },
        ],
      },
    ],
  };

  it("extrae los ecos con teléfono y descarta los que solo traen user_id", () => {
    expect(parseMetaEchoes(payload)).toEqual([
      { waMessageId: "wamid.E1", phoneNumberId: "1385032454686423", to: "5215500000001", text: "Ya voy para allá", hasMedia: false },
      { waMessageId: "wamid.E2", phoneNumberId: "1385032454686423", to: "5215500000002", text: "", hasMedia: true },
    ]);
  });

  it("ignora cuerpos inválidos", () => {
    expect(parseMetaEchoes(null)).toEqual([]);
    expect(parseMetaEchoes({ entry: "no" })).toEqual([]);
    expect(parseMetaEchoes({ entry: [{ changes: [{ value: { message_echoes: [{ id: "x", to: "1" }] } }] }] })).toEqual([]);
  });
});
