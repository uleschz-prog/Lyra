import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  appSecretProof,
  decryptWhatsappToken,
  encryptWhatsappToken,
  isMintedWebhookVerifyToken,
  metaSignature,
  mintWebhookVerifyToken,
  whatsappEncryptionReady,
} from "@/lib/whatsapp/crypto";
import { parseManualInput, verifyManualCredentials } from "@/lib/whatsapp/manual-connection";
import {
  authorizeWebhook,
  isAllowedPhoneNumber,
  isValidVerifyToken,
  payloadPhoneNumberIds,
  shouldApplyStatus,
} from "@/lib/whatsapp/webhook-auth";
import { customerWindowError, isCustomerWindowOpen, WINDOW_CLOSED_ERROR } from "@/lib/whatsapp/window";

const KEY = "ab".repeat(32);
const PN_A = "111111111111111";
const PN_B = "222222222222222";
const WABA = "333333333333333";

function payloadFor(phoneNumberId: string) {
  return {
    object: "whatsapp_business_account",
    entry: [{ id: WABA, changes: [{ field: "messages", value: { metadata: { phone_number_id: phoneNumberId }, messages: [] } }] }],
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("cifrado del token (AES-256-GCM)", () => {
  beforeEach(() => vi.stubEnv("WHATSAPP_TOKEN_ENCRYPTION_KEY", KEY));

  it("cifra y descifra sin dejar el token en claro", () => {
    const token = "EAAG-token-de-prueba-123456789";
    const sealed = encryptWhatsappToken(token);
    expect(sealed).not.toContain(token);
    expect(sealed.startsWith("v1.")).toBe(true);
    expect(decryptWhatsappToken(sealed)).toBe(token);
    expect(encryptWhatsappToken(token)).not.toBe(sealed);
  });

  it("rechaza un texto cifrado alterado o con otra clave", () => {
    const sealed = encryptWhatsappToken("EAAG-token-de-prueba-123456789");
    const parts = sealed.split(".");
    const data = Buffer.from(parts[3], "base64url");
    data[0] ^= 1;
    expect(() => decryptWhatsappToken([parts[0], parts[1], parts[2], data.toString("base64url")].join("."))).toThrow();
    vi.stubEnv("WHATSAPP_TOKEN_ENCRYPTION_KEY", "cd".repeat(32));
    expect(() => decryptWhatsappToken(sealed)).toThrow();
  });

  it("reporta si falta la clave", () => {
    expect(whatsappEncryptionReady()).toBe(true);
    vi.stubEnv("WHATSAPP_TOKEN_ENCRYPTION_KEY", "");
    expect(whatsappEncryptionReady()).toBe(false);
  });

  it("appsecret_proof es HMAC-SHA256 en hex", () => {
    expect(appSecretProof("tok", "sec")).toMatch(/^[0-9a-f]{64}$/);
    expect(appSecretProof("tok", "sec")).not.toBe(appSecretProof("tok", "otro"));
  });
});

describe("token de verificación del webhook", () => {
  beforeEach(() => vi.stubEnv("WHATSAPP_TOKEN_ENCRYPTION_KEY", KEY));

  it("acepta tokens emitidos por LYRA y rechaza falsificados", () => {
    const token = mintWebhookVerifyToken();
    expect(isMintedWebhookVerifyToken(token)).toBe(true);
    expect(isMintedWebhookVerifyToken(`${token.slice(0, -1)}${token.endsWith("0") ? "1" : "0"}`)).toBe(false);
    expect(isMintedWebhookVerifyToken("lyra_wh_000000000000000000000000.00000000000000000000000000000000")).toBe(false);
    vi.stubEnv("WHATSAPP_TOKEN_ENCRYPTION_KEY", "cd".repeat(32));
    expect(isMintedWebhookVerifyToken(token)).toBe(false);
  });

  it("GET acepta el token global o uno emitido, nada más", () => {
    expect(isValidVerifyToken("global-123", "global-123")).toBe(true);
    expect(isValidVerifyToken("global-124", "global-123")).toBe(false);
    expect(isValidVerifyToken(mintWebhookVerifyToken(), undefined)).toBe(true);
    expect(isValidVerifyToken(null, "global-123")).toBe(false);
    expect(isValidVerifyToken("", "")).toBe(false);
  });
});

describe("firma y enrutamiento del webhook", () => {
  const raw = JSON.stringify(payloadFor(PN_A));

  it("extrae los phone_number_id del payload", () => {
    expect(payloadPhoneNumberIds(payloadFor(PN_A))).toEqual([PN_A]);
    expect(payloadPhoneNumberIds(null)).toEqual([]);
    expect(payloadPhoneNumberIds({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "x; drop" } } }] }] })).toEqual([]);
  });

  it("la firma con el secreto de LYRA autoriza cualquier número", () => {
    const auth = authorizeWebhook({ raw, signature: metaSignature("lyra", raw), globalSecret: "lyra", candidates: [] });
    expect(auth).toEqual({ ok: true, allowAll: true });
    expect(isAllowedPhoneNumber(auth, PN_B)).toBe(true);
  });

  it("la firma con el secreto de un socio solo autoriza SU número", () => {
    const auth = authorizeWebhook({
      raw,
      signature: metaSignature("secreto-a", raw),
      globalSecret: "lyra",
      candidates: [
        { phoneNumberId: PN_A, appSecret: "secreto-a" },
        { phoneNumberId: PN_B, appSecret: "secreto-b" },
      ],
    });
    expect(auth.ok).toBe(true);
    expect(isAllowedPhoneNumber(auth, PN_A)).toBe(true);
    expect(isAllowedPhoneNumber(auth, PN_B)).toBe(false);
  });

  it("rechaza firmas ausentes, inválidas o de otro cuerpo", () => {
    const candidates = [{ phoneNumberId: PN_A, appSecret: "secreto-a" }];
    expect(authorizeWebhook({ raw, signature: null, globalSecret: "lyra", candidates }).ok).toBe(false);
    expect(authorizeWebhook({ raw, signature: metaSignature("otro", raw), globalSecret: "lyra", candidates }).ok).toBe(false);
    expect(authorizeWebhook({ raw, signature: metaSignature("secreto-a", `${raw} `), globalSecret: "lyra", candidates }).ok).toBe(false);
    expect(authorizeWebhook({ raw, signature: metaSignature("lyra", raw), globalSecret: null, candidates }).ok).toBe(false);
  });

  it("los estados no retroceden", () => {
    expect(shouldApplyStatus("sent", "delivered")).toBe(true);
    expect(shouldApplyStatus("delivered", "read")).toBe(true);
    expect(shouldApplyStatus("read", "delivered")).toBe(false);
    expect(shouldApplyStatus("read", "sent")).toBe(false);
    expect(shouldApplyStatus("sent", "failed")).toBe(true);
    expect(shouldApplyStatus("failed", "read")).toBe(false);
    expect(shouldApplyStatus("sent", "inventado")).toBe(false);
  });
});

describe("ventana de 24 horas", () => {
  const now = new Date("2026-12-01T18:00:00Z");
  const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 3_600_000);

  it("texto libre solo dentro de la ventana", () => {
    expect(isCustomerWindowOpen(hoursAgo(1), now)).toBe(true);
    expect(isCustomerWindowOpen(hoursAgo(23.9), now)).toBe(true);
    expect(isCustomerWindowOpen(hoursAgo(24), now)).toBe(false);
    expect(isCustomerWindowOpen(null, now)).toBe(false);
    expect(customerWindowError({ text: "hola" }, hoursAgo(2), now)).toBeNull();
    expect(customerWindowError({ text: "hola" }, hoursAgo(30), now)).toBe(WINDOW_CLOSED_ERROR);
    expect(customerWindowError({ text: "hola" }, null, now)).toBe(WINDOW_CLOSED_ERROR);
  });

  it("las plantillas siempre se permiten", () => {
    expect(customerWindowError({ template: "recordatorio" }, null, now)).toBeNull();
    expect(customerWindowError({ template: "recordatorio" }, hoursAgo(100), now)).toBeNull();
  });
});

describe("datos de la conexión manual", () => {
  const good = { phoneNumberId: ` ${PN_A} `, wabaId: WABA, accessToken: "EAAGtokenvalido1234567890" };

  it("limpia y acepta datos válidos", () => {
    const parsed = parseManualInput({ ...good, appSecret: "a".repeat(32) });
    expect(parsed).toMatchObject({ ok: true, phoneNumberId: PN_A, wabaId: WABA, appSecret: "a".repeat(32) });
    expect(parseManualInput(good)).toMatchObject({ ok: true, appSecret: null });
  });

  it("rechaza datos mal formados sin llamar a Meta", () => {
    expect(parseManualInput({ ...good, phoneNumberId: "abc" }).ok).toBe(false);
    expect(parseManualInput({ ...good, wabaId: PN_A }).ok).toBe(false);
    expect(parseManualInput({ ...good, accessToken: "con espacios en el token 123" }).ok).toBe(false);
    expect(parseManualInput({ ...good, accessToken: 42 }).ok).toBe(false);
    expect(parseManualInput({ ...good, appSecret: "no-hex" }).ok).toBe(false);
  });
});

describe("validación con Meta (fetch simulado)", () => {
  const creds = { phoneNumberId: PN_A, wabaId: WABA, token: "EAAGtokenvalido1234567890", appSecret: null as string | null };

  function mockGraph(handler: (url: URL) => { status?: number; body: unknown }) {
    const fetchMock = vi.fn(async (input: string | URL) => {
      const result = handler(new URL(String(input)));
      return new Response(JSON.stringify(result.body), { status: result.status ?? 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  const okPhone = (url: URL) => {
    if (url.pathname.endsWith("/phone_numbers")) return { body: { data: [{ id: PN_A }] } };
    return { body: { id: PN_A, display_phone_number: "+52 55 0000 0000", verified_name: "Mi negocio" } };
  };

  it("acepta un token de la app de LYRA (appsecret_proof con WHATSAPP_APP_SECRET)", async () => {
    vi.stubEnv("WHATSAPP_APP_SECRET", "lyra-secret");
    const fetchMock = mockGraph(okPhone);
    const result = await verifyManualCredentials(creds);
    expect(result).toMatchObject({ ok: true, appSecret: null, phone: { verified_name: "Mi negocio" } });
    const proofCall = fetchMock.mock.calls.map(([url]) => new URL(String(url))).find((url) => url.searchParams.has("appsecret_proof"));
    expect(proofCall?.searchParams.get("appsecret_proof")).toBe(appSecretProof(creds.token, "lyra-secret"));
    for (const [url] of fetchMock.mock.calls) expect(String(url)).not.toContain(creds.token);
  });

  it("pide el App Secret si el token es de otra app", async () => {
    vi.stubEnv("WHATSAPP_APP_SECRET", "lyra-secret");
    mockGraph((url) => (url.searchParams.has("appsecret_proof") ? { status: 400, body: { error: { message: "Invalid appsecret_proof", code: 100 } } } : okPhone(url)));
    const result = await verifyManualCredentials(creds);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("App Secret");
  });

  it("acepta el App Secret propio cuando Meta valida el proof", async () => {
    mockGraph(okPhone);
    const result = await verifyManualCredentials({ ...creds, appSecret: "b".repeat(32) });
    expect(result).toMatchObject({ ok: true, appSecret: "b".repeat(32) });
  });

  it("explica un token inválido", async () => {
    mockGraph(() => ({ status: 401, body: { error: { message: "Invalid OAuth access token", code: 190 } } }));
    const result = await verifyManualCredentials(creds);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("token no es válido");
  });

  it("rechaza un número que no pertenece a la WABA", async () => {
    mockGraph((url) => (url.pathname.endsWith("/phone_numbers") ? { body: { data: [{ id: PN_B }] } } : okPhone(url)));
    const result = await verifyManualCredentials(creds);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("no pertenece");
  });
});
