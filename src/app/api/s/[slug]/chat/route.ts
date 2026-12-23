import { NextResponse } from "next/server";

import { clientIp, checkAuthLimit, recordAuthAttempt, type AuthAttemptDb } from "@/lib/auth/rate-limit";
import { isSuspended } from "@/lib/auth/suspension";
import { canUseVega } from "@/lib/vega/access";
import { chargeCredits, creditPrices, refundCharge } from "@/lib/credits";
import { getPrisma } from "@/lib/prisma";
import { readStoredFiles } from "@/lib/builder/storage";
import { findPublished } from "@/lib/publish/core";
import { parseAgentChatInput, publishedAgentSpec, publishedAgentSystem } from "@/lib/publish/agent-chat";
import { vegaConfigured } from "@/lib/vega/gemini-stream";
import { openVegaStream } from "@/lib/vega/model-gateway";
import { costStatus, degradedModels, recordUsage } from "@/lib/vega/cost-cap";
import { summarizeUsage } from "@/lib/vega/usage";
import { geminiCredentials } from "@/lib/ai/models";

export const maxDuration = 60;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

function reply(status: number, body: unknown, extra: Record<string, string> = {}) {
  return NextResponse.json(body, {
    status,
    headers: { ...cors, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra },
  });
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: cors });
}

async function readBoundedBody(request: Request, limit: number) {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  const { slug: rawSlug } = await context.params;
  const slug = rawSlug.toLowerCase();
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > 16_000) return reply(413, { error: "La conversación es demasiado larga." });
  if (!vegaConfigured()) return reply(503, { error: "Este agente no puede responder en este momento. Intenta más tarde." });

  const db = getPrisma();
  const target = await findPublished(db, slug).catch(() => null);
  if (!target || target.kind !== "agente") return reply(404, { error: "Este agente no está disponible." });

  const rawFiles = target.version.filesUrl ? await readStoredFiles(target.version.filesUrl) : target.version.files;
  const spec = publishedAgentSpec(rawFiles);
  if (!spec) return reply(503, { error: "La configuración de este agente no está disponible." });

  const bodyText = await readBoundedBody(request, 16_000).catch(() => null);
  if (bodyText === null) return reply(413, { error: "La conversación es demasiado larga." });
  let rawBody: unknown;
  try {
    rawBody = JSON.parse(bodyText);
  } catch {
    return reply(400, { error: "Solicitud no válida." });
  }
  const input = parseAgentChatInput(rawBody);
  if (!input.ok) return reply(400, { error: input.error });

  const ip = clientIp(request);
  try {
    const rateDb = db as unknown as AuthAttemptDb;
    const limited = await checkAuthLimit(rateDb, "agent", { ip, id: slug });
    if (!limited.allowed) {
      return reply(429, { error: "Has enviado varios mensajes. Espera un momento e inténtalo de nuevo." }, { "Retry-After": String(limited.retryAfterSeconds) });
    }
    await recordAuthAttempt(rateDb, "agent", { ip, id: slug });
  } catch (error) {
    console.error("[published-agent] rate limit", error instanceof Error ? error.name : typeof error);
    return reply(503, { error: "Este agente no puede responder en este momento. Intenta más tarde." });
  }

  const owner = await db.user.findUnique({ where: { id: target.ownerId }, select: { id: true, role: true, package: true, suspendedUntil: true } });
  if (!owner || !canUseVega(owner) || isSuspended(owner.suspendedUntil)) return reply(503, { error: "Este agente no está disponible temporalmente." });

  let cost;
  try {
    cost = await costStatus({ id: owner.id, package: owner.package, role: owner.role });
  } catch (error) {
    console.error("[published-agent] cost status", error instanceof Error ? error.name : typeof error);
    return reply(503, { error: "Este agente no puede responder en este momento. Intenta más tarde." });
  }
  if (cost.level === "capped") {
    console.info("[published-agent] owner usage capped", { projectId: target.projectId });
    return reply(503, { error: "Este agente alcanzó temporalmente su límite de uso. Intenta más tarde." });
  }

  const charge = await chargeCredits(
    owner.id,
    creditPrices.vegaMessage,
    "Vega · respuesta de agente publicado",
    `public-agent:${target.projectId}:${input.requestId}`,
  );
  if (!charge.ok) {
    console.info("[published-agent] owner credits unavailable", { projectId: target.projectId });
    return reply(402, { error: "Este agente no puede responder en este momento. Intenta más tarde." });
  }
  if (charge.duplicate) return reply(409, { error: "Ese mensaje ya se procesó." });

  try {
    const contents = [
      ...input.history.map((item) => ({ role: item.role === "assistant" ? "model" as const : "user" as const, parts: [{ text: item.content }] })),
      { role: "user" as const, parts: [{ text: input.message }] },
    ];
    const stream = await openVegaStream(
      publishedAgentSystem(spec),
      contents,
      [],
      {
        timeoutMs: 40_000,
        tier: "rapido",
        models: cost.degrade ? degradedModels(geminiCredentials().model) : null,
        generation: { maxOutputTokens: 700, temperature: 0.6 },
        label: "published-agent",
      },
    );
    if (!stream.ok) {
      await refundCharge(charge.chargeId);
      return reply(stream.status === 0 ? 503 : 502, { error: "No pude conectar con el agente. Intenta de nuevo." });
    }

    let answer = "";
    for await (const part of stream.parts) {
      if (part.text && !part.thought && answer.length < 5001) answer += part.text.slice(0, 5001 - answer.length);
    }
    answer = answer.trim().slice(0, 5000);
    if (!answer) {
      await refundCharge(charge.chargeId);
      return reply(502, { error: "El agente no pudo preparar una respuesta. Intenta de nuevo." });
    }

    await recordUsage({
      userId: owner.id,
      conversationId: null,
      source: "chat",
      usage: summarizeUsage([stream.usage]),
      degraded: cost.degrade,
    });
    return reply(200, { answer });
  } catch (error) {
    await refundCharge(charge.chargeId);
    console.error("[published-agent] response failed", { projectId: target.projectId, errorType: error instanceof Error ? error.name : typeof error });
    return reply(502, { error: "No pude conectar con el agente. Intenta de nuevo." });
  }
}
