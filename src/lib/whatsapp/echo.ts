/**
 * Coexistencia: mensajes que el socio escribe a mano desde la app WhatsApp Business (`smb_message_echoes`).
 * Se guardan en la bandeja y marcan el chat para que Vega no se meta mientras el socio atiende.
 */
import { getPrisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { canonicalPhone, samePhone } from "@/lib/whatsapp/phone";
import type { WhatsappEcho } from "@/lib/whatsapp/parse";
import { findChatByPhone } from "@/lib/whatsapp/reply-settings";

export type EchoOutcome = "recorded" | "duplicate" | "owner-chat" | "ignored";

export async function recordOwnerEcho(
  connection: { id: string; userId: string; ownerPhone: string | null; user: { vegaWhatsapp: string | null } },
  echo: WhatsappEcho,
  now: Date = new Date(),
): Promise<EchoOutcome> {
  if (!canonicalPhone(echo.to)) return "ignored";
  // Lo que el socio le escribe a su propio número (el chat con Vega) no cuenta como atender a un cliente.
  if (samePhone(echo.to, connection.ownerPhone ?? connection.user.vegaWhatsapp)) return "owner-chat";

  const prisma = getPrisma();
  // Los mensajes que LYRA envió por la API ya están guardados con su id: no son una respuesta manual.
  const known = await prisma.whatsappMessage.findUnique({ where: { waMessageId: echo.waMessageId }, select: { id: true } });
  if (known) return "duplicate";

  const existing = await findChatByPhone(connection.id, echo.to, { id: true });
  const chat =
    existing ??
    (await prisma.whatsappChat.upsert({
      where: { connectionId_phone: { connectionId: connection.id, phone: echo.to } },
      create: { userId: connection.userId, connectionId: connection.id, phone: echo.to, lastOwnerMessageAt: now },
      update: {},
      select: { id: true },
    }));
  try {
    await prisma.whatsappMessage.create({
      data: {
        userId: connection.userId,
        connectionId: connection.id,
        chatRowId: chat.id,
        waMessageId: echo.waMessageId,
        direction: "outbound",
        senderType: "owner_app",
        text: echo.text || (echo.hasMedia ? "(archivo enviado desde la app)" : ""),
        status: "sent",
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return "duplicate";
    throw error;
  }
  await prisma.whatsappChat.update({ where: { id: chat.id }, data: { lastOwnerMessageAt: now } });
  return "recorded";
}
