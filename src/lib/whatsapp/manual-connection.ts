/**
 * Conexión de WhatsApp Business con credenciales manuales (sin Embedded Signup).
 *
 * Mientras el negocio de LYRA no esté verificado en Meta (y no sea Tech Provider), cada socio
 * conecta su propio número pegando: phone_number_id, waba_id y un token de usuario del sistema
 * (permanente) con whatsapp_business_messaging + whatsapp_business_management. Se guarda en la
 * misma fila `WhatsappConnection` que usa Embedded Signup (`connectionMethod = "manual"`), así que
 * el día que Embedded Signup esté disponible solo cambia la forma de obtener el token.
 *
 * El token y el App Secret se cifran con AES-256-GCM (WHATSAPP_TOKEN_ENCRYPTION_KEY) y nunca se
 * devuelven al navegador.
 */
import { getPrisma } from "@/lib/prisma";
import {
  decryptWhatsappToken,
  encryptWhatsappToken,
  mintWebhookVerifyToken,
  whatsappEncryptionReady,
} from "@/lib/whatsapp/crypto";
import { NEW_CONNECTION_REPLY_MODE } from "@/lib/whatsapp/reply-rules";
import { accessToken, graphRequest, validAssetId, type GraphResult } from "@/lib/whatsapp/meta-business";

export type ManualConnectionInput = {
  phoneNumberId: unknown;
  wabaId: unknown;
  accessToken: unknown;
  appSecret?: unknown;
};

export type PhoneInfo = {
  id?: string;
  display_phone_number?: string;
  verified_name?: string;
  quality_rating?: string;
  code_verification_status?: string;
  name_status?: string;
};

export type ConnectionStatusView = {
  connected: boolean;
  method: string | null;
  phone: string | null;
  verifiedName: string | null;
  phoneNumberId: string | null;
  wabaId: string | null;
  usesOwnApp: boolean;
  lastVerifiedAt: string | null;
  lastWebhookAt: string | null;
  webhookSubscribedAt: string | null;
  webhookOverride: boolean;
  webhookVerifyToken: string | null;
  lastError: string | null;
  needsReconnect: boolean;
};

type Result<T = Record<string, never>> = ({ ok: true } & T) | { ok: false; error: string };

const TOKEN_RE = /^[A-Za-z0-9_\-.|]{20,1024}$/;
const SECRET_RE = /^[0-9a-f]{32}$/i;

/** Limpia y valida lo que pegó el socio, sin llamar a Meta. */
export function parseManualInput(input: ManualConnectionInput): Result<{ phoneNumberId: string; wabaId: string; token: string; appSecret: string | null }> {
  const phoneNumberId = typeof input.phoneNumberId === "string" ? input.phoneNumberId.trim() : "";
  const wabaId = typeof input.wabaId === "string" ? input.wabaId.trim() : "";
  const token = typeof input.accessToken === "string" ? input.accessToken.trim() : "";
  const appSecret = typeof input.appSecret === "string" ? input.appSecret.trim() : "";
  if (!validAssetId(phoneNumberId)) return { ok: false, error: "El identificador del número de teléfono (phone_number_id) debe ser solo dígitos." };
  if (!validAssetId(wabaId)) return { ok: false, error: "El identificador de la cuenta de WhatsApp Business (waba_id) debe ser solo dígitos." };
  if (phoneNumberId === wabaId) return { ok: false, error: "El phone_number_id y el waba_id son diferentes; revisa que no hayas pegado el mismo dato dos veces." };
  if (!TOKEN_RE.test(token)) return { ok: false, error: "El token de acceso no tiene un formato válido. Copia el token completo, sin espacios." };
  if (appSecret && !SECRET_RE.test(appSecret)) return { ok: false, error: "El App Secret son 32 caracteres hexadecimales (Configuración de la app → Básica)." };
  return { ok: true, phoneNumberId, wabaId, token, appSecret: appSecret || null };
}

export function lyraWebhookUrl(origin?: string | null) {
  const base = (process.env.NEXT_PUBLIC_APP_URL?.trim() || origin || "").replace(/\/+$/, "");
  return base ? `${base}/api/whatsapp/webhook` : null;
}

/** Explica en español los errores típicos de Meta al validar credenciales. */
function friendlyGraphError(result: { error: string; code?: number }, what: string) {
  if (result.code === 190) return "Meta dice que el token no es válido o ya expiró. Genera un token nuevo del usuario del sistema.";
  if (result.code === 10 || result.code === 200) return `El token no tiene permiso para ${what}. Revisa que incluya whatsapp_business_messaging y whatsapp_business_management y que el usuario del sistema tenga asignada la cuenta de WhatsApp.`;
  if (result.code === 100) return `Meta no encontró ${what} con ese identificador o el token no tiene acceso a él.`;
  return `Meta rechazó la validación (${what}): ${result.error}`;
}

export type VerifiedCredentials = {
  phone: PhoneInfo;
  appSecret: string | null;
};

/**
 * Valida contra Meta antes de guardar:
 * 1. GET /{phone_number_id}: el token existe y ve el número.
 * 2. GET /{waba_id}/phone_numbers: el número pertenece a esa WABA.
 * 3. App Secret: si se dio, se comprueba con appsecret_proof; si no, el token debe ser de la app
 *    de LYRA (WHATSAPP_APP_SECRET), porque Meta firma los webhooks con el secreto de la app.
 */
export async function verifyManualCredentials(input: { phoneNumberId: string; wabaId: string; token: string; appSecret: string | null }): Promise<Result<VerifiedCredentials>> {
  const phone = await graphRequest<PhoneInfo>(
    `${encodeURIComponent(input.phoneNumberId)}?fields=id,display_phone_number,verified_name,quality_rating,code_verification_status,name_status`,
    input.token,
  );
  if (!phone.ok) return { ok: false, error: friendlyGraphError(phone, "el número de teléfono") };

  const numbers = await graphRequest<{ data?: { id?: string }[] }>(`${encodeURIComponent(input.wabaId)}/phone_numbers?fields=id&limit=100`, input.token);
  if (!numbers.ok) return { ok: false, error: friendlyGraphError(numbers, "la cuenta de WhatsApp Business (WABA)") };
  if (!(numbers.data.data ?? []).some((row) => row.id === input.phoneNumberId)) {
    return { ok: false, error: "Ese número no pertenece a la cuenta de WhatsApp Business (WABA) que escribiste." };
  }

  if (input.appSecret) {
    const proof = await graphRequest<{ id?: string }>(`${encodeURIComponent(input.phoneNumberId)}?fields=id`, input.token, "GET", undefined, input.appSecret);
    if (!proof.ok) return { ok: false, error: "El App Secret no corresponde a la app de Meta de este token. Cópialo de Configuración de la app → Básica." };
    return { ok: true, phone: phone.data, appSecret: input.appSecret };
  }
  const lyraSecret = process.env.WHATSAPP_APP_SECRET?.trim();
  if (lyraSecret) {
    const proof = await graphRequest<{ id?: string }>(`${encodeURIComponent(input.phoneNumberId)}?fields=id`, input.token, "GET", undefined, lyraSecret);
    if (proof.ok) return { ok: true, phone: phone.data, appSecret: null };
  }
  return {
    ok: false,
    error: "Este token es de tu propia app de Meta. Agrega también el App Secret de esa app (Configuración de la app → Básica) para que LYRA pueda comprobar que los mensajes que llegan vienen de Meta.",
  };
}

/**
 * Suscribe la app del token a los webhooks de la WABA. Primero intenta mandar los mensajes al
 * webhook de LYRA con override_callback_uri (Meta verifica la URL con el token de verificación);
 * si Meta no lo acepta, suscribe sin override (sirve si la app ya tiene la URL de LYRA configurada).
 */
export async function subscribeWaba(input: { wabaId: string; token: string; appSecret: string | null; callbackUrl: string | null; verifyToken: string }) {
  const path = `${encodeURIComponent(input.wabaId)}/subscribed_apps`;
  let overrideError: string | null = null;
  if (input.callbackUrl) {
    const withOverride = await graphRequest<{ success?: boolean }>(
      path,
      input.token,
      "POST",
      { override_callback_uri: input.callbackUrl, verify_token: input.verifyToken },
      input.appSecret,
    );
    if (withOverride.ok) return { subscribed: true, override: true, error: null };
    overrideError = withOverride.error;
  }
  const plain = await graphRequest<{ success?: boolean }>(path, input.token, "POST", undefined, input.appSecret);
  if (plain.ok) return { subscribed: true, override: false, error: overrideError };
  return { subscribed: false, override: false, error: plain.error };
}

export async function connectManualWhatsapp(userId: string, raw: ManualConnectionInput, origin?: string | null): Promise<Result<{ status: ConnectionStatusView; warning: string | null }>> {
  if (!whatsappEncryptionReady()) {
    return { ok: false, error: "LYRA todavía no tiene configurada la clave de cifrado de WhatsApp (WHATSAPP_TOKEN_ENCRYPTION_KEY). Avísale al administrador." };
  }
  const parsed = parseManualInput(raw);
  if (!parsed.ok) return parsed;

  const prisma = getPrisma();
  const [current, owner] = await Promise.all([
    prisma.whatsappConnection.findUnique({ where: { userId }, select: { id: true, phoneNumberId: true, status: true, accessTokenEncrypted: true, webhookVerifyToken: true } }),
    prisma.whatsappConnection.findUnique({ where: { phoneNumberId: parsed.phoneNumberId }, select: { userId: true } }),
  ]);
  if (owner && owner.userId !== userId) return { ok: false, error: "Ese número ya está vinculado a otra cuenta de LYRA." };
  if (current && current.phoneNumberId !== parsed.phoneNumberId) {
    const [chats, messages] = await Promise.all([
      prisma.whatsappChat.count({ where: { connectionId: current.id } }),
      prisma.whatsappMessage.count({ where: { connectionId: current.id } }),
    ]);
    if (chats || messages) {
      return { ok: false, error: "Ya tienes otro número conectado con conversaciones guardadas. Desconéctalo primero (eso borra sus conversaciones en LYRA)." };
    }
  }

  const verified = await verifyManualCredentials(parsed);
  if (!verified.ok) return verified;

  const verifyToken = current?.phoneNumberId === parsed.phoneNumberId && current.webhookVerifyToken ? current.webhookVerifyToken : mintWebhookVerifyToken();
  const subscription = await subscribeWaba({
    wabaId: parsed.wabaId,
    token: parsed.token,
    appSecret: verified.appSecret,
    callbackUrl: lyraWebhookUrl(origin),
    verifyToken,
  });

  const now = new Date();
  const data = {
    phoneNumberId: parsed.phoneNumberId,
    wabaId: parsed.wabaId,
    businessId: null,
    displayPhoneNumber: verified.phone.display_phone_number ?? null,
    verifiedName: verified.phone.verified_name ?? null,
    accessTokenEncrypted: encryptWhatsappToken(parsed.token),
    appSecretEncrypted: verified.appSecret ? encryptWhatsappToken(verified.appSecret) : null,
    tokenExpiresAt: null,
    status: "active",
    connectionMethod: "manual",
    webhookVerifyToken: verifyToken,
    webhookSubscribedAt: subscription.subscribed ? now : null,
    webhookOverride: subscription.override,
    lastVerifiedAt: now,
    lastError: subscription.subscribed ? null : `No se pudo suscribir el webhook: ${subscription.error ?? "error desconocido"}`.slice(0, 300),
  };
  try {
    if (current) await prisma.whatsappConnection.update({ where: { id: current.id }, data });
    else await prisma.whatsappConnection.create({ data: { userId, ...data, replyMode: NEW_CONNECTION_REPLY_MODE } });
  } catch {
    return { ok: false, error: "No pudimos guardar la conexión. Verifica que el número no esté vinculado a otra cuenta." };
  }

  const warning = subscription.subscribed
    ? subscription.override
      ? null
      : "Meta aceptó la suscripción pero no el desvío automático al webhook de LYRA. Si tu app de Meta tiene otra URL de webhook, configura la de LYRA a mano (ver pasos abajo)."
    : "Tu número quedó conectado para enviar, pero Meta no aceptó suscribir el webhook. Sigue los pasos manuales de abajo para recibir mensajes.";
  return { ok: true, status: await manualConnectionStatus(userId), warning };
}

/** Vuelve a comprobar el token contra Meta y actualiza el estado. */
export async function testManualWhatsapp(userId: string): Promise<Result<{ status: ConnectionStatusView }>> {
  const prisma = getPrisma();
  const connection = await prisma.whatsappConnection.findUnique({ where: { userId } });
  if (!connection || connection.status !== "active") return { ok: false, error: "No tienes un número de WhatsApp conectado." };
  if (connection.lastVerifiedAt && Date.now() - connection.lastVerifiedAt.getTime() < 10_000) {
    return { ok: false, error: "Espera unos segundos antes de volver a probar." };
  }
  const auth = accessToken(connection);
  if (!auth.ok) return { ok: false, error: auth.error };
  const phone: GraphResult<PhoneInfo> = await graphRequest<PhoneInfo>(
    `${encodeURIComponent(connection.phoneNumberId)}?fields=id,display_phone_number,verified_name,quality_rating`,
    auth.token,
    "GET",
    undefined,
    auth.appSecret,
  );
  if (!phone.ok) {
    const error = friendlyGraphError(phone, "el número de teléfono");
    await prisma.whatsappConnection.update({ where: { id: connection.id }, data: { lastError: error.slice(0, 300), lastVerifiedAt: new Date() } });
    return { ok: false, error };
  }
  await prisma.whatsappConnection.update({
    where: { id: connection.id },
    data: {
      lastVerifiedAt: new Date(),
      lastError: null,
      displayPhoneNumber: phone.data.display_phone_number ?? connection.displayPhoneNumber,
      verifiedName: phone.data.verified_name ?? connection.verifiedName,
    },
  });
  return { ok: true, status: await manualConnectionStatus(userId) };
}

/** Estado para la pantalla: nunca incluye el token ni el App Secret. */
export async function manualConnectionStatus(userId: string): Promise<ConnectionStatusView> {
  const connection = await getPrisma().whatsappConnection.findUnique({
    where: { userId },
    select: {
      status: true,
      connectionMethod: true,
      displayPhoneNumber: true,
      verifiedName: true,
      phoneNumberId: true,
      wabaId: true,
      appSecretEncrypted: true,
      accessTokenEncrypted: true,
      tokenExpiresAt: true,
      lastVerifiedAt: true,
      lastWebhookAt: true,
      webhookSubscribedAt: true,
      webhookOverride: true,
      webhookVerifyToken: true,
      lastError: true,
    },
  });
  if (!connection || connection.status !== "active") {
    return {
      connected: false,
      method: null,
      phone: null,
      verifiedName: null,
      phoneNumberId: null,
      wabaId: null,
      usesOwnApp: false,
      lastVerifiedAt: null,
      lastWebhookAt: null,
      webhookSubscribedAt: null,
      webhookOverride: false,
      webhookVerifyToken: null,
      lastError: null,
      needsReconnect: false,
    };
  }
  return {
    connected: true,
    method: connection.connectionMethod,
    phone: connection.displayPhoneNumber,
    verifiedName: connection.verifiedName,
    phoneNumberId: connection.phoneNumberId,
    wabaId: connection.wabaId,
    usesOwnApp: Boolean(connection.appSecretEncrypted),
    lastVerifiedAt: connection.lastVerifiedAt?.toISOString() ?? null,
    lastWebhookAt: connection.lastWebhookAt?.toISOString() ?? null,
    webhookSubscribedAt: connection.webhookSubscribedAt?.toISOString() ?? null,
    webhookOverride: connection.webhookOverride,
    webhookVerifyToken: connection.webhookVerifyToken,
    lastError: connection.lastError,
    needsReconnect: !connection.accessTokenEncrypted || Boolean(connection.tokenExpiresAt && connection.tokenExpiresAt <= new Date()),
  };
}

/** App Secret descifrado de una conexión (para verificar la firma del webhook). */
export function connectionAppSecret(value: string | null) {
  if (!value) return null;
  try {
    return decryptWhatsappToken(value);
  } catch {
    return null;
  }
}
