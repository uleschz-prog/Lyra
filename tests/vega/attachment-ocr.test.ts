import { beforeEach, describe, expect, it, vi } from "vitest";

const model = vi.hoisted(() => ({ openVegaStream: vi.fn() }));
vi.mock("@/lib/vega/model-gateway", () => ({ openVegaStream: model.openVegaStream }));

import { extractInlineAttachmentText } from "@/lib/vega/attachment-ocr";
import { attachmentLimits } from "@/lib/vega/attachment-limits";
import { explicitlyRequestsWhatsappAgentUpdate } from "@/lib/whatsapp/instructions";

const usage = {
  provider: "gateway" as const,
  model: "test/model",
  inputTokens: 10,
  outputTokens: 10,
  reportedCostUsd: 0,
};

function transcribed(system: string, text: string, truncated = false) {
  const begin = system.match(/<<<BEGIN_[a-f0-9]+>>>/)?.[0] ?? "";
  const end = system.match(/<<<END_[a-f0-9]+>>>/)?.[0] ?? "";
  const response = `${begin}${text}${end}`;
  return {
    ok: true as const,
    provider: "gateway" as const,
    model: usage.model,
    usage,
    state: { truncated, fallbackReason: null },
    parts: (async function* () {
      yield { text: response };
    })(),
  };
}

describe("transcripción de adjuntos", () => {
  beforeEach(() => model.openVegaStream.mockReset());

  it.each([
    { name: "faq.pdf", mimeType: "application/pdf" },
    { name: "letrero.png", mimeType: "image/png" },
  ])("transcribe el texto de $name y conserva el uso del modelo", async ({ name, mimeType }) => {
    model.openVegaStream.mockImplementation(async (system: string) => transcribed(system ?? "", "Horario: lunes a viernes, 9:00 a 18:00."));
    const result = await extractInlineAttachmentText({ name, mimeType, data: Buffer.from("file").toString("base64") });

    expect(result).toMatchObject({ ok: true, text: "Horario: lunes a viernes, 9:00 a 18:00.", usage });
    expect(model.openVegaStream.mock.calls[0]?.[0]).toContain("BEGIN_");
    expect(model.openVegaStream.mock.calls[0][1][0]?.parts[0]?.inlineData).toMatchObject({ mimeType });
  });

  it("rechaza una lectura incompleta y contenido que excede el límite", async () => {
    model.openVegaStream.mockImplementation(async (system: string) => transcribed(system ?? "", "texto", true));
    const truncated = await extractInlineAttachmentText({ name: "faq.pdf", mimeType: "application/pdf", data: "JVBERi0=" });
    expect(truncated).toMatchObject({ ok: false, usage });

    model.openVegaStream.mockImplementation(async (system: string) => transcribed(system ?? "", "x".repeat(attachmentLimits.notesChars + 1)));
    const tooLong = await extractInlineAttachmentText({ name: "faq.pdf", mimeType: "application/pdf", data: "JVBERi0=" });
    expect(tooLong).toMatchObject({ ok: false, usage });
  });

  it("rechaza respuestas sin los marcadores de una transcripción completa", async () => {
    model.openVegaStream.mockResolvedValue({
      ok: true,
      provider: "gateway",
      model: usage.model,
      usage,
      state: { truncated: false, fallbackReason: null },
      parts: (async function* () {
        yield { text: "Solo una respuesta resumida." };
      })(),
    });

    const result = await extractInlineAttachmentText({ name: "faq.pdf", mimeType: "application/pdf", data: "JVBERi0=" });
    expect(result).toMatchObject({ ok: false, usage });
  });

  it("activa la importación para solicitudes explícitas de WhatsApp, incluyendo 'importa'", () => {
    expect(explicitlyRequestsWhatsappAgentUpdate("Importa este PDF a mi agente de WhatsApp")).toBe(true);
    expect(explicitlyRequestsWhatsappAgentUpdate("¿Qué texto aparece en este PDF?")).toBe(false);
  });

  it("rechaza tipos no compatibles antes de llamar al modelo", async () => {
    const result = await extractInlineAttachmentText({ name: "archivo.svg", mimeType: "image/svg+xml", data: "PHN2Zz4=" });
    expect(result.ok).toBe(false);
    expect(model.openVegaStream).not.toHaveBeenCalled();
  });
});
