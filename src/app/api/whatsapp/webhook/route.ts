import { Prisma } from "@/generated/prisma/client";
import { after, NextResponse } from "next/server";

import { getPrisma } from "@/lib/prisma";
import { connectionAppSecret } from "@/lib/whatsapp/manual-connection";
import { recordOwnerEcho } from "@/lib/whatsapp/echo";
import { parseMetaEchoes, parseMetaWebhook } from "@/lib/whatsapp/parse";
import { processWhatsappMessage, resolveConnection } from "@/lib/whatsapp/process";
import {
  authorizeWebhook,
  isAllowedPhoneNumber,
  isValidVerifyToken,
  payloadPhoneNumberIds,
  shouldApplyStatus,
} from "@/lib/whatsapp/webhook-auth";

export const maxDuration = 60;

const MAX_BODY = 512 * 1024;

/**
 * Verificación del webhook de Meta (hub.challenge). Acepta WHATSAPP_VERIFY_TOKEN (app de LYRA)
 * o el token que LYRA generó para la conexión manual de un socio.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  if (mode === "subscribe" && challenge && isValidVerifyToken(token, process.env.WHATSAPP_VERIFY_TOKEN)) {
    return new Response(challenge.slice(0, 256), { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("forbidden", { status: 403 });
}

export async function POST(request: Request) {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY) return NextResponse.json({ ok: true });

  const raw = await request.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ ok: true });
  const payload = safeParse(raw);
  const signature = request.headers.get("x-hub-signature-256");
  const globalSecret = process.env.WHATSAPP_APP_SECRET?.trim() || null;

  const prisma = getPrisma();
  // Secretos de apps propias de los socios, solo de los números que vienen en este payload.
  const ids = payloadPhoneNumberIds(payload);
  const ownApps = ids.length
    ? await prisma.whatsappConnection
        .findMany({
          where: { phoneNumberId: { in: ids }, status: "active", appSecretEncrypted: { not: null } },
          select: { phoneNumberId: true, appSecretEncrypted: true },
        })
        .catch(() => [])
    : [];
  const candidates = ownApps.flatMap((row) => {
    const appSecret = connectionAppSecret(row.appSecretEncrypted);
    return appSecret ? [{ phoneNumberId: row.phoneNumberId, appSecret }] : [];
  });
  if (!globalSecret && !candidates.length) return NextResponse.json({ ok: false }, { status: 503 });

  const auth = authorizeWebhook({ raw, signature, globalSecret, candidates });
  if (!auth.ok) return NextResponse.json({ ok: false }, { status: 401 });

  const { messages, statuses } = parseMetaWebhook(payload);
  const echoes = parseMetaEchoes(payload);
  if (!messages.length && !statuses.length && !echoes.length) return NextResponse.json({ ok: true });

  const connections = new Map<string, Awaited<ReturnType<typeof resolveConnection>>>();
  const connectionFor = async (phoneNumberId: string) => {
    if (!isAllowedPhoneNumber(auth, phoneNumberId)) return null;
    if (!connections.has(phoneNumberId)) connections.set(phoneNumberId, await resolveConnection(phoneNumberId).catch(() => null));
    return connections.get(phoneNumberId) ?? null;
  };

  for (const status of statuses) {
    // Confirmaciones de entrega, solo para mensajes salientes de la conexión dueña del número.
    const connection = await connectionFor(status.phoneNumberId);
    if (!connection) continue;
    const current = await prisma.whatsappMessage
      .findFirst({
        where: { waMessageId: status.waMessageId, connectionId: connection.id, direction: "outbound" },
        select: { id: true, status: true },
      })
      .catch(() => null);
    if (!current || !shouldApplyStatus(current.status, status.status)) continue;
    await prisma.whatsappMessage.update({ where: { id: current.id }, data: { status: status.status } }).catch(() => null);
  }

  const touched = new Set<string>();

  // Coexistencia: lo que el socio escribe a mano en la app WhatsApp Business. Se guarda y Vega se calla en ese chat un rato.
  for (const echo of echoes) {
    const connection = await connectionFor(echo.phoneNumberId);
    if (!connection) continue;
    const outcome = await recordOwnerEcho(connection, echo).catch(() => "ignored" as const);
    if (outcome === "recorded" && !touched.has(connection.id)) {
      touched.add(connection.id);
      await prisma.whatsappConnection.update({ where: { id: connection.id }, data: { lastWebhookAt: new Date() } }).catch(() => null);
    }
  }

  for (const inbound of messages) {
    const connection = await connectionFor(inbound.phoneNumberId);
    if (!connection) continue;
    let messageRowId: string | null = null;
    try {
      // waMessageId es único: si Meta reintenta el mismo mensaje, no se procesa dos veces.
      const row = await prisma.whatsappMessage.create({
        data: {
          userId: connection.userId,
          connectionId: connection.id,
          waMessageId: inbound.waMessageId,
          direction: "inbound",
          senderType: "contact",
          text: inbound.text || (inbound.hasMedia ? "(archivo sin texto)" : ""),
          status: "queued",
        },
        select: { id: true },
      });
      messageRowId = row.id;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
      continue;
    }
    if (!touched.has(connection.id)) {
      touched.add(connection.id);
      await prisma.whatsappConnection.update({ where: { id: connection.id }, data: { lastWebhookAt: new Date() } }).catch(() => null);
    }
    const rowId = messageRowId;
    after(async () => {
      await processWhatsappMessage(connection.id, inbound, rowId).catch(() => null);
    });
  }

  return NextResponse.json({ ok: true });
}

function safeParse(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}
