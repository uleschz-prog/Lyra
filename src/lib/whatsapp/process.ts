import type { Prisma } from "@/generated/prisma/client";

import { chargeCredits, creditPrices, refundCharge } from "@/lib/credits";
import { getPrisma } from "@/lib/prisma";
import { runProspectAgent, type AgentEffect } from "@/lib/whatsapp/agent/prospect-agent";
import { canUseProspectAgent } from "@/lib/whatsapp/agent/prospect-rules";
import { canUseVega } from "@/lib/vega/access";
import { ensureDefaultVegaAgent } from "@/lib/vega/agents";
import { decideAction } from "@/lib/vega/decide";
import { prepareVegaTurn, runVegaTurn } from "@/lib/vega/turn";
import { normalizePhone } from "@/lib/whatsapp/crypto";
import { isWhatsappOptOut, type WhatsappInbound } from "@/lib/whatsapp/parse";
import { samePhone } from "@/lib/whatsapp/phone";
import { parseWhatsappAgentInstructions } from "@/lib/whatsapp/instructions";
import { replyGate } from "@/lib/whatsapp/reply-rules";
import { findChatByPhone } from "@/lib/whatsapp/reply-settings";
import { sendMetaWhatsapp } from "@/lib/whatsapp/meta-business";
import { splitWhatsappText } from "@/lib/whatsapp/send";

const CHAT_BURST = 8;
const BOT_BURST = 30;

export const connectionSelect = {
  id: true,
  userId: true,
  phoneNumberId: true,
  instructions: true,
  ownerPhone: true,
  status: true,
  automation: true,
  lastError: true,
  replyMode: true,
  handoffHours: true,
  replyContacts: { select: { phone: true } },
  user: { select: { id: true, name: true, role: true, package: true, suspendedUntil: true, vegaWhatsapp: true } },
} satisfies Prisma.WhatsappConnectionSelect;

export type WhatsappConnection = Prisma.WhatsappConnectionGetPayload<{ select: typeof connectionSelect }>;

function plainReply(text: string) {
  return text.replace(/\*\*(.+?)\*\*/g, "$1").trim();
}

/** Solo se procesan números asociados explícitamente a una cuenta LYRA. */
export async function resolveConnection(phoneNumberId: string): Promise<WhatsappConnection | null> {
  return getPrisma().whatsappConnection.findFirst({
    where: { phoneNumberId, status: "active", accessTokenEncrypted: { not: null } },
    select: connectionSelect,
  });
}

function actionSummary(kind: string, payload: unknown) {
  const draft = payload as { to?: string; subject?: string; body?: string; title?: string; text?: string; name?: string };
  if (kind === "send_email") return `Correo para ${draft.to}\nAsunto: ${draft.subject}\n\n${draft.body ?? ""}`;
  if (kind === "create_event") return `Evento: ${draft.title}`;
  if (kind === "whatsapp_message") return `WhatsApp${draft.name ? ` para ${draft.name}` : ""}:\n\n${draft.text}`;
  return "Acción preparada.";
}

/** Mensajes del socio: su WhatsApp responde como Vega Bot; «confirmar»/«cancelar» decide la última acción pendiente. */
async function handleOwner(connection: WhatsappConnection, inbound: WhatsappInbound): Promise<string> {
  const user = connection.user;
  // Registra el mensaje entrante del socio (abre la ventana de 24 h) antes de responder.
  const ownerChat = await ensureOwnerChat(connection, inbound.from);
  if (!canUseVega(user)) {
    await sendMetaWhatsapp(connection.userId, inbound.from, { text: "Para platicar con Vega desde WhatsApp activa una membresía." });
    return "owner-no-vega";
  }

  const decision = inbound.text.trim().toLowerCase();
  if (ownerChat.lastPendingActionId && (decision === "confirmar" || decision === "cancelar")) {
    const decided = await decideAction(user.id, ownerChat.lastPendingActionId, decision === "confirmar");
    if (!decided.stillPending) {
      await getPrisma().whatsappChat.update({ where: { id: ownerChat.id }, data: { lastPendingActionId: null } });
    }
    await sendMetaWhatsapp(connection.userId, inbound.from, { text: decided.message });
    return "owner-decided";
  }

  const text = inbound.text || (inbound.hasMedia ? "(Te envié un archivo; por ahora solo leo texto.)" : "");
  if (!text) return "owner-empty";

  const title = "WhatsApp";
  const defaultAgent = await ensureDefaultVegaAgent(user.id);
  const prepared = await prepareVegaTurn(user, {
    source: "whatsapp",
    agentId: defaultAgent.id,
    conversationId: null,
    message: text.slice(0, 4000),
    requestId: `wa-${connection.id.slice(-8)}-${inbound.waMessageId.slice(-16)}`,
    title,
    channelNote:
      "Canal: WhatsApp. Responde en texto plano breve, sin tablas ni markdown. Si preparas una acción, te confirmarán escribiendo «confirmar» o «cancelar».",
  });
  if (!prepared.ok) {
    if (prepared.status !== 409) await sendMetaWhatsapp(connection.userId, inbound.from, { text: prepared.error });
    return "owner-error";
  }

  const pendingActions: { id: string; kind: string; payload: unknown }[] = [];
  let errorText = "";
  const result = await runVegaTurn(prepared.turn, (event) => {
    if (event.t === "action" && event.v.status === "pending") pendingActions.push({ id: event.v.id, kind: event.v.kind, payload: event.v.payload });
    if (event.t === "error") errorText = event.v;
  });
  const reply = result.content || errorText;
  if (reply) {
    for (const chunk of splitWhatsappText(plainReply(reply))) {
      await sendMetaWhatsapp(connection.userId, inbound.from, { text: chunk });
    }
  }
  for (const action of pendingActions) {
    await sendMetaWhatsapp(
      connection.userId,
      inbound.from,
      { text: `${actionSummary(action.kind, action.payload)}\n\nResponde «confirmar» para ejecutarla o «cancelar» para descartarla.` },
    );
    await getPrisma().whatsappChat.update({
      where: { id: ownerChat.id },
      data: { lastPendingActionId: action.id },
    });
  }
  return "owner-vega";
}

async function ensureOwnerChat(connection: WhatsappConnection, phone: string) {
  const prisma = getPrisma();
  return prisma.whatsappChat.upsert({
    where: { connectionId_phone: { connectionId: connection.id, phone } },
    create: { userId: connection.userId, connectionId: connection.id, phone, name: "Socio", lastInboundAt: new Date() },
    update: { lastInboundAt: new Date() },
    select: { id: true, lastPendingActionId: true },
  });
}

async function notifyOwner(connection: WhatsappConnection, text: string) {
  const owner = connection.ownerPhone ?? normalizePhone(connection.user.vegaWhatsapp);
  if (!owner) return;
  const ownerChat = await findChatByPhone(connection.id, owner, { lastInboundAt: true, optedOutAt: true });
  if (
    !ownerChat?.lastInboundAt
    || ownerChat.optedOutAt
    || Date.now() - ownerChat.lastInboundAt.getTime() >= 24 * 60 * 60_000
  ) return;
  await sendMetaWhatsapp(connection.userId, owner, { text });
}

async function applyEffects(connection: WhatsappConnection, chat: { id: string; phone: string; name: string | null }, effects: AgentEffect[]) {
  const prisma = getPrisma();
  let stop = false;
  for (const effect of effects) {
    if (effect.type === "lead") {
      const current = await prisma.whatsappChat.findUnique({ where: { id: chat.id }, select: { notes: true } });
      const notes = effect.note ? [current?.notes, effect.note].filter(Boolean).join("\n").slice(-1500) : undefined;
      await prisma.whatsappChat.update({
        where: { id: chat.id },
        data: { ...(effect.stage ? { stage: effect.stage } : {}), ...(effect.intent ? { intent: effect.intent } : {}), ...(notes ? { notes } : {}) },
      });
    } else if (effect.type === "handoff") {
      stop = true;
      await prisma.whatsappChat.update({ where: { id: chat.id }, data: { automation: "escalated" } });
      await notifyOwner(connection, `${chat.name ?? chat.phone} necesita hablar contigo por WhatsApp.\nMotivo: ${effect.reason}`);
    } else if (effect.type === "close") {
      stop = true;
      await prisma.whatsappChat.update({ where: { id: chat.id }, data: { automation: "closed" } });
    } else if (effect.type === "followup") {
      const consent = await prisma.whatsappChat.findUnique({
        where: { id: chat.id },
        select: { consentAt: true, optedOutAt: true, lastInboundAt: true },
      });
      const delayMs = effect.delay === "1h" ? 60 * 60_000 : effect.delay === "24h" ? 24 * 60 * 60_000 : 3 * 24 * 60 * 60_000;
      const withinWindow = Boolean(consent?.lastInboundAt && Date.now() + delayMs - consent.lastInboundAt.getTime() < 24 * 60 * 60_000);
      const restriction = !consent?.consentAt || consent.optedOutAt
        ? "no hay consentimiento registrado vigente"
        : !withinWindow
          ? "el envío quedaría fuera de la ventana de 24 horas y requiere una plantilla aprobada"
          : "la programación automática del agente no está habilitada";
      await notifyOwner(
        connection,
        `Vega identificó un posible seguimiento (${effect.delay}) para ${chat.name ?? chat.phone}: ${effect.reason}. No se envió automáticamente porque ${restriction}. Revisa la conversación y prográmalo desde LYRA si corresponde.`,
      );
    }
  }
  return { stop };
}

async function handleProspect(connection: WhatsappConnection, inbound: WhatsappInbound, messageRowId: string): Promise<string> {
  const prisma = getPrisma();
  const now = new Date();
  // Meta puede escribir el mismo número de México como 521… o 52…: reutilizamos el chat ya guardado.
  const existing = await findChatByPhone(connection.id, inbound.from, { id: true, phone: true, optedOutAt: true, lastOwnerMessageAt: true });
  const chatPhone = existing?.phone ?? inbound.from;
  const chat = await prisma.whatsappChat.upsert({
    where: { connectionId_phone: { connectionId: connection.id, phone: chatPhone } },
    create: { userId: connection.userId, connectionId: connection.id, phone: chatPhone, name: inbound.name, lastInboundAt: now },
    update: { name: inbound.name ?? undefined, lastInboundAt: now },
    select: { id: true, phone: true, name: true, userId: true, optedOutAt: true, automation: true, stage: true, notes: true },
  });
  await prisma.whatsappMessage.update({ where: { id: messageRowId }, data: { chatRowId: chat.id } });

  // Los mensajes siempre se guardan; la regla solo decide si Vega contesta. Si no pasa, no se envía nada.
  const gate = replyGate({
    automation: connection.automation,
    status: connection.status,
    replyMode: connection.replyMode,
    contacts: connection.replyContacts.map((row) => row.phone),
    from: inbound.from,
    handoffHours: connection.handoffHours,
    lastOwnerMessageAt: existing?.lastOwnerMessageAt,
    now,
  });

  if (isWhatsappOptOut(inbound.text)) {
    // Una baja siempre se respeta y se registra, aunque Vega no le conteste a este contacto.
    await prisma.whatsappChat.update({
      where: { id: chat.id },
      data: { optedOutAt: now, consentAt: null, consentSource: null, automation: "paused_by_contact" },
    });
    if (!gate.reply) return `silent:${gate.reason}`;
    await sendMetaWhatsapp(connection.userId, chat.phone, { text: "Listo, ya no recibirás mensajes automáticos." });
    return "opt-out";
  }
  if (!gate.reply) return `silent:${gate.reason}`;
  if (existing?.optedOutAt) return "opted-out";
  if (chat.automation === "escalated" || chat.automation === "paused_by_human") {
    await notifyOwner(connection, `${chat.name ?? chat.phone} escribió: ${(inbound.text || "(archivo)").slice(0, 600)}`);
    return "human";
  }
  if (chat.automation !== "active" || connection.status !== "active" || !connection.automation) return "paused";
  if (!canUseProspectAgent(connection.user) || (connection.user.suspendedUntil && connection.user.suspendedUntil > now)) {
    return "no-plan";
  }

  const minuteAgo = new Date(now.getTime() - 60_000);
  const [chatBurst, botBurst] = await Promise.all([
    prisma.whatsappMessage.count({ where: { chatRowId: chat.id, direction: "inbound", createdAt: { gte: minuteAgo } } }),
    prisma.whatsappMessage.count({ where: { connectionId: connection.id, direction: "outbound", createdAt: { gte: minuteAgo } } }),
  ]);
  if (chatBurst > CHAT_BURST || botBurst > BOT_BURST) return "rate-limited";

  const charge = await chargeCredits(connection.userId, creditPrices.botReply, "WhatsApp · respuesta automática", `wa:${connection.id}:${inbound.waMessageId}`);
  if (!charge.ok) {
    const warning = "Tu agente de WhatsApp dejó de responder porque no tienes créditos. Recarga en Billetera.";
    if (connection.lastError !== warning) {
      await prisma.whatsappConnection.update({ where: { id: connection.id }, data: { lastError: warning } });
      await notifyOwner(connection, warning);
    }
    return "no-credits";
  }
  if (charge.duplicate) return "duplicate";

  const history = await prisma.whatsappMessage.findMany({
    where: { chatRowId: chat.id },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { direction: true, senderType: true, text: true },
  });
  const agentInstructions = parseWhatsappAgentInstructions(connection.instructions);
  const generated = await runProspectAgent({
    ownerName: connection.user.name,
    instructions: agentInstructions.instructions,
    knowledgeDocuments: agentInstructions.documents,
    contactName: chat.name ?? chat.phone,
    campaign: null,
    stage: chat.stage,
    notes: chat.notes,
    history: history.reverse(),
    mode: "reply",
  }).catch(() => ({ ok: false as const, error: "El agente falló.", effects: [] as AgentEffect[] }));

  if (!generated.ok) {
    await refundCharge(charge.chargeId, "Reembolso: el agente de WhatsApp no respondió");
    return "agent-failed";
  }
  let delivered = true;
  for (const chunk of splitWhatsappText(generated.text)) {
    const sent = await sendMetaWhatsapp(connection.userId, chat.phone, { text: chunk });
    if (!sent.ok) {
      await prisma.whatsappMessage.create({
        data: { userId: connection.userId, connectionId: connection.id, chatRowId: chat.id, direction: "outbound", senderType: "agent", text: chunk, status: "failed", error: sent.error.slice(0, 300) },
      });
      delivered = false;
    } else {
      await prisma.whatsappMessage.create({
        data: { userId: connection.userId, connectionId: connection.id, chatRowId: chat.id, waMessageId: sent.waMessageId, direction: "outbound", senderType: "agent", text: chunk },
      });
    }
  }
  if (!delivered) {
    await refundCharge(charge.chargeId, "Reembolso: WhatsApp no entregó la respuesta");
    return "send-failed";
  }
  await applyEffects(connection, chat, generated.effects);
  return "replied";
}

/** Procesa un mensaje entrante ya guardado; se ejecuta después de responder 200 a Meta. */
export async function processWhatsappMessage(connectionId: string, inbound: WhatsappInbound, messageRowId: string) {
  const prisma = getPrisma();
  const connection = await prisma.whatsappConnection.findUnique({ where: { id: connectionId }, select: connectionSelect });
  if (!connection || connection.status === "disconnected") return "no-connection";
  const owner = connection.ownerPhone ?? normalizePhone(connection.user.vegaWhatsapp);
  if (owner && samePhone(inbound.from, owner)) return handleOwner(connection, inbound);
  return handleProspect(connection, inbound, messageRowId);
}
