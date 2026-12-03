"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import { forgetConnections } from "@/lib/ai/composio-user";
import { getCurrentUser } from "@/lib/auth/profile";
import { canUseVega } from "@/lib/vega/access";
import { connectManualWhatsapp, manualConnectionStatus, testManualWhatsapp } from "@/lib/whatsapp/manual-connection";
import { disconnectMetaWhatsapp } from "@/lib/whatsapp/meta-business";
import {
  addReplyContact,
  getReplySettings,
  removeReplyContact,
  setHandoffHours,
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

export async function addReplyRuleContact(input: { phone: string; label?: string }) {
  return mutateRules((userId) => addReplyContact(userId, input));
}

export async function removeReplyRuleContact(id: string) {
  return mutateRules((userId) => removeReplyContact(userId, id));
}
