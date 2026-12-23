"use server";

import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import { forgetConnections } from "@/lib/ai/composio-user";
import { getCurrentUser } from "@/lib/auth/profile";
import { canUseVega } from "@/lib/vega/access";
import { prepareAttachments } from "@/lib/vega/attachments";
import { connectManualWhatsapp, manualConnectionStatus, testManualWhatsapp } from "@/lib/whatsapp/manual-connection";
import { disconnectMetaWhatsapp } from "@/lib/whatsapp/meta-business";
import {
  isWhatsappKnowledgeFile,
  MAX_WHATSAPP_KNOWLEDGE_CHARS,
  MAX_WHATSAPP_KNOWLEDGE_FILE_BYTES,
} from "@/lib/whatsapp/instructions";
import {
  addReplyContact,
  getReplySettings,
  removeReplyContact,
  setHandoffHours,
  setReplyInstructions,
  setReplyMode,
  setVegaPaused,
  type ReplySettingsView,
} from "@/lib/whatsapp/reply-settings";

async function whatsappUser() {
  const user = await getCurrentUser();
  return canUseVega(user) ? user : null;
}

async function requestOrigin() {
  const store = await headers();
  const host = store.get("x-forwarded-host") ?? store.get("host");
  const proto = store.get("x-forwarded-proto") ?? "https";
  return host ? `${proto}://${host}` : null;
}

/** El token y el App Secret viajan solo hacia el servidor; la respuesta nunca los incluye. */
export async function connectWhatsappManually(input: { phoneNumberId: string; wabaId: string; accessToken: string; appSecret?: string }) {
  const user = await whatsappUser();
  if (!user) return { ok: false as const, error: "Conectar tu WhatsApp requiere una membresía activa." };
  const result = await connectManualWhatsapp(user.id, input, await requestOrigin());
  if (!result.ok) return result;
  forgetConnections(user.id);
  revalidatePath("/dashboard/whatsapp");
  return { ok: true as const, status: result.status, warning: result.warning };
}

export async function testWhatsappConnection() {
  const user = await whatsappUser();
  if (!user) return { ok: false as const, error: "Conectar tu WhatsApp requiere una membresía activa." };
  return testManualWhatsapp(user.id);
}

export async function disconnectWhatsappConnection() {
  const user = await whatsappUser();
  if (!user) return { ok: false as const, error: "Conectar tu WhatsApp requiere una membresía activa." };
  const ok = await disconnectMetaWhatsapp(user.id);
  if (!ok) return { ok: false as const, error: "No pudimos desconectar el número. Intenta de nuevo." };
  forgetConnections(user.id);
  revalidatePath("/dashboard/whatsapp");
  return { ok: true as const, status: await manualConnectionStatus(user.id) };
}

type RulesResult = { ok: true; settings: ReplySettingsView } | { ok: false; error: string };

const MEMBERSHIP_ERROR = "Conectar tu WhatsApp requiere una membresía activa.";

/** Cada cambio de reglas devuelve el estado ya actualizado para repintar la pantalla. */
async function mutateRules(change: (userId: string) => Promise<{ ok: true } | { ok: false; error: string }>): Promise<RulesResult> {
  const user = await whatsappUser();
  if (!user) return { ok: false, error: MEMBERSHIP_ERROR };
  const result = await change(user.id);
  if (!result.ok) return result;
  return { ok: true, settings: await getReplySettings(user.id) };
}

export async function loadReplySettings(): Promise<RulesResult> {
  return mutateRules(async () => ({ ok: true }));
}

export async function saveReplyMode(mode: string) {
  return mutateRules((userId) => setReplyMode(userId, mode));
}

export async function saveVegaPaused(paused: boolean) {
  return mutateRules((userId) => setVegaPaused(userId, paused));
}

export async function saveHandoffHours(hours: number) {
  return mutateRules((userId) => setHandoffHours(userId, hours));
}

export async function saveWhatsappInstructions(configuration: unknown) {
  return mutateRules((userId) => setReplyInstructions(userId, configuration));
}

export async function extractWhatsappKnowledgeFile(raw: unknown) {
  const user = await whatsappUser();
  if (!user) return { ok: false as const, error: MEMBERSHIP_ERROR };
  const settings = await getReplySettings(user.id);
  if (!settings.connected) return { ok: false as const, error: "Conecta primero tu WhatsApp." };

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false as const, error: "El archivo no tiene un formato válido." };
  const file = raw as Record<string, unknown>;
  const name = typeof file.name === "string" ? file.name.split(/[/\\]/).pop()?.slice(0, 120) ?? "" : "";
  const mime = typeof file.mime === "string" ? file.mime.slice(0, 120) : "";
  const data = typeof file.data === "string" ? file.data : "";
  if (!isWhatsappKnowledgeFile(name)) {
    return { ok: false as const, error: "Usa archivos .txt, .md, .csv, .json, .docx o .xlsx. Los PDF aún no se pueden importar como texto." };
  }
  if (!data || data.length > Math.ceil(MAX_WHATSAPP_KNOWLEDGE_FILE_BYTES / 3) * 4 + 8) {
    return { ok: false as const, error: "El archivo está vacío o supera el límite de 450 KB." };
  }
  if (Buffer.from(data, "base64").byteLength > MAX_WHATSAPP_KNOWLEDGE_FILE_BYTES) {
    return { ok: false as const, error: "El archivo supera el límite de 450 KB." };
  }

  const parsed = await prepareAttachments([{ kind: "file", name, mime, data }]);
  if (!parsed.ok) return { ok: false as const, error: parsed.error };
  const document = parsed.items[0];
  if (!document || document.inline) {
    return { ok: false as const, error: "No pude extraer texto de ese archivo. Usa .txt, .md, .csv, .json, .docx o .xlsx." };
  }
  const content = (document.knowledgeContent ?? document.excerpt).trim();
  if (!content) return { ok: false as const, error: `No encontré texto en «${document.name}».` };
  if (content.length > MAX_WHATSAPP_KNOWLEDGE_CHARS) {
    return { ok: false as const, error: `El texto de «${document.name}» supera el límite de ${MAX_WHATSAPP_KNOWLEDGE_CHARS.toLocaleString("es-MX")} caracteres. Divide el archivo o reduce su contenido.` };
  }
  return { ok: true as const, document: { id: randomUUID(), name: document.name, content } };
}

export async function addReplyRuleContact(input: { phone: string; label?: string }) {
  return mutateRules((userId) => addReplyContact(userId, input));
}

export async function removeReplyRuleContact(id: string) {
  return mutateRules((userId) => removeReplyContact(userId, id));
}
