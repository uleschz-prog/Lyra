import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MAX_WHATSAPP_INSTRUCTIONS_CHARS } from "@/lib/whatsapp/instructions";

const mocks = vi.hoisted(() => ({
  connectionFindFirst: vi.fn(),
  connectionFindUnique: vi.fn(),
  connectionCreate: vi.fn(),
  connectionUpdate: vi.fn(),
  connectionUpdateMany: vi.fn(),
  contactFindMany: vi.fn(),
  contactCreate: vi.fn(),
  contactUpdate: vi.fn(),
  contactDeleteMany: vi.fn(),
  chatCount: vi.fn(),
  messageCount: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  getPrisma: () => ({
    whatsappConnection: {
      findFirst: mocks.connectionFindFirst,
      findUnique: mocks.connectionFindUnique,
      create: mocks.connectionCreate,
      update: mocks.connectionUpdate,
      updateMany: mocks.connectionUpdateMany,
    },
    whatsappReplyContact: {
      findMany: mocks.contactFindMany,
      create: mocks.contactCreate,
      update: mocks.contactUpdate,
      deleteMany: mocks.contactDeleteMany,
    },
    whatsappChat: { count: mocks.chatCount },
    whatsappMessage: { count: mocks.messageCount },
  }),
}));

const { addReplyContact, appendReplyInstructions, removeReplyContact, setHandoffHours, setReplyInstructions, setReplyMode, setVegaPaused } = await import("@/lib/whatsapp/reply-settings");
const { connectManualWhatsapp } = await import("@/lib/whatsapp/manual-connection");

const connection = { id: "conn1", instructions: "", ownerPhone: null, user: { vegaWhatsapp: "5217711364209" } };

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.connectionFindFirst.mockResolvedValue(connection);
  mocks.contactFindMany.mockResolvedValue([]);
  mocks.contactCreate.mockResolvedValue({});
  mocks.contactDeleteMany.mockResolvedValue({ count: 1 });
  mocks.connectionUpdate.mockResolvedValue({});
  mocks.connectionUpdateMany.mockResolvedValue({ count: 1 });
});

it("agrega instrucciones y archivos desde el chat sin borrar la configuración existente", async () => {
  const saved = await appendReplyInstructions("user1", {
    instructions: "Responde con mensajes breves.",
    documents: [{ id: "doc_123456", name: "precios.txt", content: "Consulta: $250." }],
  });
  expect(saved).toEqual({ ok: true, instructionsAdded: true, documentsUpdated: 1 });
  const update = mocks.connectionUpdateMany.mock.calls[0][0];
  expect(update.where).toEqual({ id: "conn1", instructions: "" });
  expect(update.data.instructions).toContain("Responde con mensajes breves.");
  expect(update.data.instructions).toContain("Consulta: $250.");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("contactos de la regla", () => {
  it("guarda el número canónico (52 + 10 dígitos) y la etiqueta", async () => {
    expect(await addReplyContact("user1", { phone: "+52 1 771 136 4208", label: " Esposa " })).toEqual({ ok: true, phone: "527711364208" });
    expect(mocks.contactCreate).toHaveBeenCalledWith({ data: { connectionId: "conn1", phone: "527711364208", label: "Esposa" } });
  });

  it("no duplica un contacto aunque lo escriban con la otra forma del número", async () => {
    mocks.contactFindMany.mockResolvedValue([{ id: "c1", phone: "5217711364208" }]);
    expect(await addReplyContact("user1", { phone: "771 136 4208", label: "Esposa" })).toMatchObject({ ok: true });
    expect(mocks.contactCreate).not.toHaveBeenCalled();
    expect(mocks.contactUpdate).toHaveBeenCalledWith({ where: { id: "c1" }, data: { label: "Esposa" } });
  });

  it("rechaza el propio número del socio (con Vega siempre habla) y números inválidos", async () => {
    const own = await addReplyContact("user1", { phone: "+52 771 136 4209" });
    expect(own.ok).toBe(false);
    expect((await addReplyContact("user1", { phone: "abc" })).ok).toBe(false);
    expect(mocks.contactCreate).not.toHaveBeenCalled();
  });

  it("limita el tamaño de la lista", async () => {
    mocks.contactFindMany.mockResolvedValue(Array.from({ length: 200 }, (_, i) => ({ id: `c${i}`, phone: `52771000${String(i).padStart(4, "0")}` })));
    const result = await addReplyContact("user1", { phone: "+52 771 136 4208" });
    expect(result.ok).toBe(false);
  });

  it("quitar solo afecta a contactos de la conexión del propio usuario", async () => {
    await removeReplyContact("user1", "c9");
    expect(mocks.contactDeleteMany).toHaveBeenCalledWith({ where: { id: "c9", connectionId: "conn1" } });
    mocks.connectionFindFirst.mockResolvedValue(null);
    expect((await removeReplyContact("user2", "c9")).ok).toBe(false);
  });

  it("guarda las instrucciones dentro de la conexión activa del socio", async () => {
    const result = await setReplyInstructions("user1", {
      instructions: "Contesta con tono cercano.",
      documents: [{ id: "doc_123456", name: "precios.txt", content: "Consulta: $250." }],
    });
    expect(result).toEqual({ ok: true });
    expect(mocks.connectionUpdate).toHaveBeenCalledWith({
      where: { id: "conn1" },
      data: { instructions: expect.stringContaining('"version":1') },
    });
  });

  it("rechaza contenido fuera de los límites sin escribirlo", async () => {
    const result = await setReplyInstructions("user1", { instructions: "x".repeat(MAX_WHATSAPP_INSTRUCTIONS_CHARS + 1), documents: [] });
    expect(result.ok).toBe(false);
    expect(mocks.connectionUpdate).not.toHaveBeenCalled();
  });

  it("sin conexión activa no se puede cambiar nada", async () => {
    mocks.connectionFindFirst.mockResolvedValue(null);
    expect((await addReplyContact("user1", { phone: "+52 771 136 4208" })).ok).toBe(false);
    expect((await setReplyMode("user1", "ALL")).ok).toBe(false);
    expect((await setVegaPaused("user1", true)).ok).toBe(false);
    expect((await setReplyInstructions("user1", { instructions: "x", documents: [] })).ok).toBe(false);
  });
});

describe("modo, pausa y relevo", () => {
  it("valida el modo y la pausa; la pausa invierte `automation`", async () => {
    expect((await setReplyMode("user1", "TODOS")).ok).toBe(false);
    expect(await setReplyMode("user1", "BLOCKLIST")).toEqual({ ok: true });
    expect(mocks.connectionUpdate).toHaveBeenLastCalledWith({ where: { id: "conn1" }, data: { replyMode: "BLOCKLIST" } });
    expect((await setVegaPaused("user1", "si" as unknown as boolean)).ok).toBe(false);
    await setVegaPaused("user1", true);
    expect(mocks.connectionUpdate).toHaveBeenLastCalledWith({ where: { id: "conn1" }, data: { automation: false } });
    await setVegaPaused("user1", false);
    expect(mocks.connectionUpdate).toHaveBeenLastCalledWith({ where: { id: "conn1" }, data: { automation: true } });
  });

  it("solo acepta las horas de relevo ofrecidas", async () => {
    expect((await setHandoffHours("user1", 5)).ok).toBe(false);
    expect((await setHandoffHours("user1", 24)).ok).toBe(true);
    expect((await setHandoffHours("user1", 0)).ok).toBe(true);
  });
});

describe("modo inicial de una conexión", () => {
  const input = { phoneNumberId: "1385032454686423", wabaId: "333333333333333", accessToken: "EAAGtokenvalido1234567890", appSecret: "a".repeat(32) };

  beforeEach(() => {
    vi.stubEnv("WHATSAPP_TOKEN_ENCRYPTION_KEY", "ab".repeat(32));
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://lyyra.vercel.app");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL) => {
        const path = new URL(String(url)).pathname;
        if (path.endsWith("/phone_numbers")) return new Response(JSON.stringify({ data: [{ id: input.phoneNumberId }] }), { status: 200 });
        if (path.endsWith("/subscribed_apps")) return new Response(JSON.stringify({ success: true }), { status: 200 });
        return new Response(JSON.stringify({ id: input.phoneNumberId, display_phone_number: "+52 1 771 136 4208", verified_name: "Ule" }), { status: 200 });
      }),
    );
  });

  it("una conexión NUEVA nace en ALLOWLIST (Vega no responde a nadie hasta elegir contactos)", async () => {
    mocks.connectionFindUnique.mockResolvedValue(null);
    mocks.connectionCreate.mockResolvedValue({});
    const result = await connectManualWhatsapp("user1", input);
    expect(result.ok).toBe(true);
    expect(mocks.connectionCreate).toHaveBeenCalledWith({ data: expect.objectContaining({ userId: "user1", replyMode: "ALLOWLIST" }) });
  });

  it("volver a conectar una conexión existente NO cambia su modo ni sus reglas", async () => {
    mocks.connectionFindUnique.mockResolvedValue({ id: "conn1", phoneNumberId: input.phoneNumberId, status: "active", accessTokenEncrypted: "x", webhookVerifyToken: null, userId: "user1" });
    const result = await connectManualWhatsapp("user1", input);
    expect(result.ok).toBe(true);
    expect(mocks.connectionUpdate).toHaveBeenCalledTimes(1);
    const data = mocks.connectionUpdate.mock.calls[0][0].data as Record<string, unknown>;
    expect(data).not.toHaveProperty("replyMode");
    expect(data).not.toHaveProperty("automation");
    expect(data).not.toHaveProperty("handoffHours");
    expect(mocks.connectionCreate).not.toHaveBeenCalled();
  });
});
