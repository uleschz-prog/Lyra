/** Lectura y cambios de las reglas de respuesta de Vega de un socio (todo se acota a SU conexión). */
import { getPrisma } from "@/lib/prisma";
import {
  parseWhatsappAgentInstructions,
  serializeWhatsappAgentInstructions,
  type WhatsappKnowledgeDocument,
} from "@/lib/whatsapp/instructions";
import { canonicalPhone, formatPhone, parseContactPhone, phoneVariants } from "@/lib/whatsapp/phone";
import {
  contactSet,
  isHandoffHours,
  isReplyMode,
  MAX_REPLY_CONTACTS,
  type ReplyMode,
} from "@/lib/whatsapp/reply-rules";

export type ReplyContactView = { id: string; phone: string; display: string; label: string | null };
export type RecentChatView = { phone: string; display: string; name: string | null };

export type ReplySettingsView = {
  connected: boolean;
  replyMode: ReplyMode;
  /** `true` = Vega pausada: recibe y guarda, pero no responde. */
  paused: boolean;
  handoffHours: number;
  instructions: string;
  knowledge: WhatsappKnowledgeDocument[];
  contacts: ReplyContactView[];
  recent: RecentChatView[];
  lastOwnerMessageAt: string | null;
};

type Result<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };

const EMPTY: ReplySettingsView = {
  connected: false,
  replyMode: "ALL",
  paused: false,
  handoffHours: 12,
  instructions: "",
  knowledge: [],
  contacts: [],
  recent: [],
  lastOwnerMessageAt: null,
};

async function ownConnection(userId: string) {
  return getPrisma().whatsappConnection.findFirst({
    where: { userId, status: "active" },
    select: { id: true, instructions: true, ownerPhone: true, user: { select: { vegaWhatsapp: true } } },
  });
}

export async function getReplySettings(userId: string): Promise<ReplySettingsView> {
  const prisma = getPrisma();
  const connection = await prisma.whatsappConnection.findFirst({
    where: { userId, status: "active" },
    select: {
      id: true,
      replyMode: true,
      automation: true,
      handoffHours: true,
      instructions: true,
      ownerPhone: true,
      user: { select: { vegaWhatsapp: true } },
      replyContacts: { orderBy: { createdAt: "desc" }, select: { id: true, phone: true, label: true } },
    },
  });
  if (!connection) return EMPTY;
  const listed = contactSet(connection.replyContacts.map((row) => row.phone));
  const instructions = parseWhatsappAgentInstructions(connection.instructions);
  const owner = canonicalPhone(connection.ownerPhone ?? connection.user.vegaWhatsapp);
  const [chats, echo] = await Promise.all([
    prisma.whatsappChat.findMany({
      where: { connectionId: connection.id, lastInboundAt: { not: null } },
      orderBy: { lastInboundAt: "desc" },
      take: 40,
      select: { phone: true, name: true },
    }),
    prisma.whatsappChat.aggregate({ where: { connectionId: connection.id }, _max: { lastOwnerMessageAt: true } }),
  ]);
  const seen = new Set<string>();
  const recent: RecentChatView[] = [];
  for (const chat of chats) {
    const phone = canonicalPhone(chat.phone);
    if (!phone || phone === owner || listed.has(phone) || seen.has(phone)) continue;
    seen.add(phone);
    recent.push({ phone, display: formatPhone(phone), name: chat.name });
    if (recent.length >= 12) break;
  }
  return {
    connected: true,
    replyMode: connection.replyMode,
    paused: !connection.automation,
    handoffHours: connection.handoffHours,
    instructions: instructions.instructions,
    knowledge: instructions.documents,
    contacts: connection.replyContacts.map((row) => ({ id: row.id, phone: row.phone, display: formatPhone(row.phone), label: row.label })),
    recent,
    lastOwnerMessageAt: echo._max.lastOwnerMessageAt?.toISOString() ?? null,
  };
}

export async function setReplyMode(userId: string, mode: unknown): Promise<Result> {
  if (!isReplyMode(mode)) return { ok: false, error: "Modo no válido." };
  const connection = await ownConnection(userId);
  if (!connection) return { ok: false, error: "Conecta primero tu WhatsApp." };
  await getPrisma().whatsappConnection.update({ where: { id: connection.id }, data: { replyMode: mode } });
  return { ok: true };
}

export async function setVegaPaused(userId: string, paused: unknown): Promise<Result> {
  if (typeof paused !== "boolean") return { ok: false, error: "Valor no válido." };
  const connection = await ownConnection(userId);
  if (!connection) return { ok: false, error: "Conecta primero tu WhatsApp." };
  await getPrisma().whatsappConnection.update({ where: { id: connection.id }, data: { automation: !paused } });
  return { ok: true };
}

export async function setHandoffHours(userId: string, hours: unknown): Promise<Result> {
  if (!isHandoffHours(hours)) return { ok: false, error: "Opción no válida." };
  const connection = await ownConnection(userId);
  if (!connection) return { ok: false, error: "Conecta primero tu WhatsApp." };
  await getPrisma().whatsappConnection.update({ where: { id: connection.id }, data: { handoffHours: hours } });
  return { ok: true };
}

export async function setReplyInstructions(userId: string, raw: unknown): Promise<Result> {
  const serialized = serializeWhatsappAgentInstructions(raw);
  if (!serialized.ok) return { ok: false, error: serialized.error };
  const connection = await ownConnection(userId);
  if (!connection) return { ok: false, error: "Conecta primero tu WhatsApp." };
  await getPrisma().whatsappConnection.update({
    where: { id: connection.id },
    data: { instructions: serialized.value.serialized },
  });
  return { ok: true };
}

export async function appendReplyInstructions(
  userId: string,
  raw: unknown,
): Promise<Result<{ instructionsAdded: boolean; documentsUpdated: number }>> {
  const addition = serializeWhatsappAgentInstructions(raw);
  if (!addition.ok) return addition;
  if (!addition.value.configuration.instructions && !addition.value.configuration.documents.length) {
    return { ok: false, error: "Escribe una instrucción o adjunta un archivo para agregar al agente." };
  }

  const prisma = getPrisma();
  const connection = await prisma.whatsappConnection.findFirst({
    where: { userId, status: "active" },
    select: { id: true, instructions: true },
  });
  if (!connection) return { ok: false, error: "No tienes un WhatsApp conectado para configurar." };

  const current = parseWhatsappAgentInstructions(connection.instructions);
  const incomingInstructions = addition.value.configuration.instructions;
  const instructionsAdded = Boolean(incomingInstructions && !current.instructions.includes(incomingInstructions));
  const instructions = instructionsAdded
    ? [current.instructions, incomingInstructions].filter(Boolean).join("\n\n")
    : current.instructions;
  const documents = [...current.documents];
  let documentsUpdated = 0;
  for (const incoming of addition.value.configuration.documents) {
    const existingIndex = documents.findIndex((document) => document.name.toLowerCase() === incoming.name.toLowerCase());
    if (existingIndex === -1) {
      documents.push(incoming);
      documentsUpdated += 1;
    } else if (documents[existingIndex].content !== incoming.content) {
      documents[existingIndex] = { ...incoming, id: documents[existingIndex].id };
      documentsUpdated += 1;
    }
  }

  const saved = serializeWhatsappAgentInstructions({ instructions, documents });
  if (!saved.ok) return saved;
  if (saved.value.serialized === connection.instructions) {
    return { ok: true, instructionsAdded, documentsUpdated };
  }
  const updated = await prisma.whatsappConnection.updateMany({
    where: { id: connection.id, instructions: connection.instructions },
    data: { instructions: saved.value.serialized },
  });
  if (updated.count !== 1) {
    return { ok: false, error: "Las instrucciones cambiaron mientras las guardaba. Vuelve a intentarlo para conservar lo más reciente." };
  }
  return { ok: true, instructionsAdded, documentsUpdated };
}

export async function addReplyContact(userId: string, input: { phone: unknown; label?: unknown }): Promise<Result<{ phone: string }>> {
  const parsed = parseContactPhone(input.phone);
  if (!parsed.ok) return parsed;
  const connection = await ownConnection(userId);
  if (!connection) return { ok: false, error: "Conecta primero tu WhatsApp." };
  if (canonicalPhone(connection.ownerPhone ?? connection.user.vegaWhatsapp) === parsed.phone) {
    return { ok: false, error: "Ese es tu propio número: contigo Vega siempre habla, no necesitas agregarlo." };
  }
  const label = typeof input.label === "string" ? input.label.trim().slice(0, 60) || null : null;
  const prisma = getPrisma();
  const existing = await prisma.whatsappReplyContact.findMany({ where: { connectionId: connection.id }, select: { id: true, phone: true } });
  const duplicate = existing.find((row) => canonicalPhone(row.phone) === parsed.phone);
  if (duplicate) {
    if (label) await prisma.whatsappReplyContact.update({ where: { id: duplicate.id }, data: { label } });
    return { ok: true, phone: parsed.phone };
  }
  if (existing.length >= MAX_REPLY_CONTACTS) {
    return { ok: false, error: `La lista admite hasta ${MAX_REPLY_CONTACTS} contactos.` };
  }
  await prisma.whatsappReplyContact.create({ data: { connectionId: connection.id, phone: parsed.phone, label } });
  return { ok: true, phone: parsed.phone };
}

export async function removeReplyContact(userId: string, id: unknown): Promise<Result> {
  if (typeof id !== "string" || !id) return { ok: false, error: "Contacto no válido." };
  const connection = await ownConnection(userId);
  if (!connection) return { ok: false, error: "Conecta primero tu WhatsApp." };
  await getPrisma().whatsappReplyContact.deleteMany({ where: { id, connectionId: connection.id } });
  return { ok: true };
}

/** Chat guardado de un contacto, buscándolo por todas las variantes del número (521… / 52…). */
export async function findChatByPhone<T extends Record<string, true>>(connectionId: string, phone: string, select: T) {
  const variants = phoneVariants(phone);
  if (!variants.length) return null;
  return getPrisma().whatsappChat.findFirst({
    where: { connectionId, phone: { in: variants } },
    orderBy: { lastInboundAt: { sort: "desc", nulls: "last" } },
    select,
  });
}
