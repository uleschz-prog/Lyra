import { beforeEach, describe, expect, it, vi } from "vitest";

import { serializeWhatsappAgentInstructions } from "@/lib/whatsapp/instructions";

const mocks = vi.hoisted(() => ({
  connectionFindUnique: vi.fn(),
  connectionUpdate: vi.fn(),
  chatFindFirst: vi.fn(),
  chatUpsert: vi.fn(),
  chatUpdate: vi.fn(),
  messageUpdate: vi.fn(),
  messageCount: vi.fn(),
  messageFindMany: vi.fn(),
  messageCreate: vi.fn(),
  chargeCredits: vi.fn(),
  refundCharge: vi.fn(),
  runProspectAgent: vi.fn(),
  sendMetaWhatsapp: vi.fn(),
  prepareVegaTurn: vi.fn(),
  runVegaTurn: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  getPrisma: () => ({
    whatsappConnection: { findUnique: mocks.connectionFindUnique, update: mocks.connectionUpdate },
    whatsappChat: { findFirst: mocks.chatFindFirst, upsert: mocks.chatUpsert, update: mocks.chatUpdate },
    whatsappMessage: { update: mocks.messageUpdate, count: mocks.messageCount, findMany: mocks.messageFindMany, create: mocks.messageCreate },
  }),
}));
vi.mock("@/lib/credits", () => ({
  chargeCredits: mocks.chargeCredits,
  refundCharge: mocks.refundCharge,
  creditPrices: { botReply: 1 },
}));
vi.mock("@/lib/whatsapp/agent/prospect-agent", () => ({ runProspectAgent: mocks.runProspectAgent }));
vi.mock("@/lib/whatsapp/meta-business", () => ({ sendMetaWhatsapp: mocks.sendMetaWhatsapp }));
vi.mock("@/lib/vega/access", () => ({ canUseVega: () => true }));
vi.mock("@/lib/vega/agents", () => ({ ensureDefaultVegaAgent: async () => ({ id: "agent" }) }));
vi.mock("@/lib/vega/decide", () => ({ decideAction: vi.fn() }));
vi.mock("@/lib/vega/turn", () => ({ prepareVegaTurn: mocks.prepareVegaTurn, runVegaTurn: mocks.runVegaTurn }));

const { processWhatsappMessage } = await import("@/lib/whatsapp/process");

const WIFE = "527711364208";
const OWNER = "527711364209";

type Overrides = Partial<{
  replyMode: "ALL" | "ALLOWLIST" | "BLOCKLIST";
  contacts: string[];
  automation: boolean;
  handoffHours: number;
  instructions: string;
}>;

function connection(overrides: Overrides = {}) {
  return {
    id: "conn1",
    userId: "user1",
    phoneNumberId: "1385032454686423",
    instructions: overrides.instructions ?? "",
    ownerPhone: null,
    status: "active",
    automation: overrides.automation ?? true,
    lastError: null,
    replyMode: overrides.replyMode ?? "ALL",
    handoffHours: overrides.handoffHours ?? 12,
    replyContacts: (overrides.contacts ?? []).map((phone) => ({ phone })),
    user: { id: "user1", name: "Ule", role: "ADMIN", package: "CORPORATE", suspendedUntil: null, vegaWhatsapp: OWNER },
  };
}

function inbound(from: string, text = "hola") {
  return { waMessageId: `wamid.${from}.${text}`, phoneNumberId: "1385032454686423", from, name: "Contacto", text, hasMedia: false };
}

type ChatState = { phone: string; lastOwnerMessageAt: Date | null; optedOutAt: Date | null };

function setup(conn: ReturnType<typeof connection>, existing: ChatState | null = null) {
  mocks.connectionFindUnique.mockResolvedValue(conn);
  mocks.chatFindFirst.mockResolvedValue(existing ? { id: "chat1", ...existing } : null);
  mocks.chatUpsert.mockImplementation(async ({ where }: { where: { connectionId_phone: { phone: string } } }) => ({
    id: "chat1",
    phone: where.connectionId_phone.phone,
    name: "Contacto",
    userId: "user1",
    optedOutAt: existing?.optedOutAt ?? null,
    automation: "active",
    stage: "nuevo",
    notes: null,
  }));
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.chatUpdate.mockResolvedValue({});
  mocks.messageUpdate.mockResolvedValue({});
  mocks.messageCount.mockResolvedValue(0);
  mocks.messageFindMany.mockResolvedValue([]);
  mocks.messageCreate.mockResolvedValue({});
  mocks.chargeCredits.mockResolvedValue({ ok: true, chargeId: "charge1", duplicate: false });
  mocks.refundCharge.mockResolvedValue(undefined);
  mocks.runProspectAgent.mockResolvedValue({ ok: true, text: "¡Hola! Soy Vega.", effects: [] });
  mocks.sendMetaWhatsapp.mockResolvedValue({ ok: true, waMessageId: "wamid.out" });
});

function expectSilent() {
  expect(mocks.runProspectAgent).not.toHaveBeenCalled();
  expect(mocks.chargeCredits).not.toHaveBeenCalled();
  expect(mocks.sendMetaWhatsapp).not.toHaveBeenCalled();
}

describe("Vega solo responde si el remitente pasa la regla (el mensaje siempre se guarda)", () => {
  it("conexión existente (ALL): sigue respondiendo a cualquiera", async () => {
    setup(connection());
    expect(await processWhatsappMessage("conn1", inbound(WIFE), "row1")).toBe("replied");
    expect(mocks.runProspectAgent).toHaveBeenCalledTimes(1);
    expect(mocks.sendMetaWhatsapp).toHaveBeenCalled();
  });

  it("entrega al agente las instrucciones guardadas y los documentos de referencia", async () => {
    const saved = serializeWhatsappAgentInstructions({
      instructions: "Habla con tono cercano.",
      documents: [{ id: "doc_123456", name: "precios.txt", content: "Consulta: $250." }],
    });
    if (!saved.ok) throw new Error(saved.error);
    setup(connection({ instructions: saved.value.serialized }));

    expect(await processWhatsappMessage("conn1", inbound(WIFE), "row1")).toBe("replied");
    expect(mocks.runProspectAgent).toHaveBeenCalledWith(expect.objectContaining({
      instructions: "Habla con tono cercano.",
      knowledgeDocuments: [{ id: "doc_123456", name: "precios.txt", content: "Consulta: $250." }],
    }));
  });

  it("ALLOWLIST: contacto fuera de la lista → se guarda y vinculado al chat, pero Vega calla", async () => {
    setup(connection({ replyMode: "ALLOWLIST", contacts: ["529999999999"] }));
    expect(await processWhatsappMessage("conn1", inbound(WIFE), "row1")).toBe("silent:not-allowed");
    expect(mocks.messageUpdate).toHaveBeenCalledWith({ where: { id: "row1" }, data: { chatRowId: "chat1" } });
    expectSilent();
  });

  it("ALLOWLIST vacía (conexión nueva): Vega no le responde a nadie", async () => {
    setup(connection({ replyMode: "ALLOWLIST" }));
    expect(await processWhatsappMessage("conn1", inbound(WIFE), "row1")).toBe("silent:not-allowed");
    expectSilent();
  });

  it("ALLOWLIST: contacto de la lista responde aunque Meta use el 521 y la lista el 52 (y al revés)", async () => {
    setup(connection({ replyMode: "ALLOWLIST", contacts: [WIFE] }));
    expect(await processWhatsappMessage("conn1", inbound("5217711364208"), "row1")).toBe("replied");

    mocks.runProspectAgent.mockClear();
    setup(connection({ replyMode: "ALLOWLIST", contacts: ["5217711364208"] }));
    expect(await processWhatsappMessage("conn1", inbound(WIFE), "row2")).toBe("replied");
    expect(mocks.runProspectAgent).toHaveBeenCalledTimes(1);
  });

  it("BLOCKLIST: el bloqueado calla (también con el 521), el resto sigue", async () => {
    setup(connection({ replyMode: "BLOCKLIST", contacts: [WIFE] }));
    expect(await processWhatsappMessage("conn1", inbound("5217711364208"), "row1")).toBe("silent:blocked");
    expectSilent();
    setup(connection({ replyMode: "BLOCKLIST", contacts: [WIFE] }));
    expect(await processWhatsappMessage("conn1", inbound("5215500000001"), "row2")).toBe("replied");
  });

  it("Vega pausada: recibe y guarda pero no responde, aun en modo ALL", async () => {
    setup(connection({ automation: false }));
    expect(await processWhatsappMessage("conn1", inbound(WIFE), "row1")).toBe("silent:paused");
    expect(mocks.messageUpdate).toHaveBeenCalled();
    expectSilent();
  });

  it("el socio siempre habla con Vega, incluso en ALLOWLIST vacía y con el prefijo 521", async () => {
    setup(connection({ replyMode: "ALLOWLIST" }));
    mocks.chatUpsert.mockResolvedValue({ id: "ownerChat", lastPendingActionId: null });
    mocks.prepareVegaTurn.mockResolvedValue({ ok: true, turn: { userMessage: "hola" } });
    mocks.runVegaTurn.mockResolvedValue({ content: "Aquí estoy", actionIds: [] });
    expect(await processWhatsappMessage("conn1", inbound("5217711364209", "hola vega"), "row1")).toBe("owner-vega");
    expect(mocks.prepareVegaTurn).toHaveBeenCalled();
    expect(mocks.runProspectAgent).not.toHaveBeenCalled();
  });
});

describe("relevo cuando el socio contesta a mano", () => {
  const recent = (hours: number) => new Date(Date.now() - hours * 3_600_000);

  it("contacto permitido pero el socio le escribió hace 2 h → Vega calla", async () => {
    setup(connection({ replyMode: "ALLOWLIST", contacts: [WIFE] }), { phone: WIFE, lastOwnerMessageAt: recent(2), optedOutAt: null });
    expect(await processWhatsappMessage("conn1", inbound(WIFE), "row1")).toBe("silent:handoff");
    expectSilent();
  });

  it("pasadas las horas configuradas, Vega vuelve a responder", async () => {
    setup(connection({ handoffHours: 6 }), { phone: WIFE, lastOwnerMessageAt: recent(7), optedOutAt: null });
    expect(await processWhatsappMessage("conn1", inbound(WIFE), "row1")).toBe("replied");
  });

  it("con el relevo desactivado (0 h) Vega responde enseguida", async () => {
    setup(connection({ handoffHours: 0 }), { phone: WIFE, lastOwnerMessageAt: recent(0.1), optedOutAt: null });
    expect(await processWhatsappMessage("conn1", inbound(WIFE), "row1")).toBe("replied");
  });

  it("reutiliza el chat guardado con la otra forma del número (no crea un duplicado)", async () => {
    setup(connection(), { phone: "5217711364208", lastOwnerMessageAt: null, optedOutAt: null });
    await processWhatsappMessage("conn1", inbound(WIFE), "row1");
    expect(mocks.chatUpsert.mock.calls[0][0].where.connectionId_phone.phone).toBe("5217711364208");
  });
});

describe("bajas", () => {
  it("una baja de un contacto al que Vega no responde se registra, pero sin enviarle nada", async () => {
    setup(connection({ replyMode: "ALLOWLIST" }));
    expect(await processWhatsappMessage("conn1", inbound(WIFE, "stop"), "row1")).toBe("silent:not-allowed");
    expect(mocks.chatUpdate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ automation: "paused_by_contact" }) }));
    expect(mocks.sendMetaWhatsapp).not.toHaveBeenCalled();
  });

  it("una baja de un contacto al que sí se responde confirma como antes", async () => {
    setup(connection());
    expect(await processWhatsappMessage("conn1", inbound(WIFE, "stop"), "row1")).toBe("opt-out");
    expect(mocks.sendMetaWhatsapp).toHaveBeenCalledWith("user1", WIFE, { text: "Listo, ya no recibirás mensajes automáticos." });
  });
});
