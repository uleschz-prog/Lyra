/**
 * Autenticación y enrutamiento del webhook único de WhatsApp (`/api/whatsapp/webhook`).
 *
 * Meta firma cada POST con el App Secret de la app dueña de la suscripción:
 * - números conectados con la app de LYRA (Embedded Signup o token de la app de LYRA) → WHATSAPP_APP_SECRET;
 * - números conectados con la app propia del socio → el App Secret de esa app (guardado cifrado).
 *
 * Regla anti-suplantación: una firma válida con el secreto de un socio solo autoriza los
 * phone_number_id de ESE socio. Solo la firma con el secreto global de LYRA autoriza cualquier número.
 */
import { safeEqualText, isMintedWebhookVerifyToken, verifyMetaSignature } from "@/lib/whatsapp/crypto";

export type WebhookSecretCandidate = { phoneNumberId: string; appSecret: string };

export type WebhookAuthorization = { ok: false } | { ok: true; allowAll: true } | { ok: true; allowAll: false; phoneNumberIds: Set<string> };

/** phone_number_id que aparecen en `entry[].changes[].value.metadata`. */
export function payloadPhoneNumberIds(payload: unknown): string[] {
  const ids = new Set<string>();
  const entries = Array.isArray((payload as { entry?: unknown })?.entry) ? (payload as { entry: unknown[] }).entry : [];
  for (const entry of entries) {
    const changes = Array.isArray((entry as { changes?: unknown })?.changes) ? (entry as { changes: unknown[] }).changes : [];
    for (const change of changes) {
      const id = (change as { value?: { metadata?: { phone_number_id?: unknown } } })?.value?.metadata?.phone_number_id;
      if (typeof id === "string" && /^\d{5,40}$/.test(id)) ids.add(id);
    }
  }
  return [...ids];
}

export function authorizeWebhook(input: {
  raw: string;
  signature: string | null;
  globalSecret: string | null | undefined;
  candidates: WebhookSecretCandidate[];
}): WebhookAuthorization {
  if (!input.signature) return { ok: false };
  if (input.globalSecret && verifyMetaSignature(input.globalSecret, input.raw, input.signature)) return { ok: true, allowAll: true };
  const allowed = new Set<string>();
  for (const candidate of input.candidates) {
    if (verifyMetaSignature(candidate.appSecret, input.raw, input.signature)) allowed.add(candidate.phoneNumberId);
  }
  return allowed.size ? { ok: true, allowAll: false, phoneNumberIds: allowed } : { ok: false };
}

export function isAllowedPhoneNumber(auth: WebhookAuthorization, phoneNumberId: string) {
  if (!auth.ok) return false;
  return auth.allowAll || auth.phoneNumberIds.has(phoneNumberId);
}

/** GET hub.challenge: acepta el token global o uno emitido por LYRA para una conexión. */
export function isValidVerifyToken(token: string | null, globalToken: string | null | undefined) {
  if (!token) return false;
  if (globalToken && safeEqualText(token, globalToken)) return true;
  return isMintedWebhookVerifyToken(token);
}

const STATUS_RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3, failed: 4 };

/** Los estados de Meta pueden llegar desordenados: no bajamos de «read» a «delivered», por ejemplo. */
export function shouldApplyStatus(current: string | null | undefined, next: string) {
  if (!(next in STATUS_RANK)) return false;
  if (!current || !(current in STATUS_RANK)) return true;
  if (current === "failed") return false;
  return STATUS_RANK[next] > STATUS_RANK[current];
}
