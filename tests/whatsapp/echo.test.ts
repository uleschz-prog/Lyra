import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  messageFindUnique: vi.fn(),
  messageCreate: vi.fn(),
  chatFindFirst: vi.fn(),
  chatUpsert: vi.fn(),
  chatUpdate: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  getPrisma: () => ({
    whatsappMessage: { findUnique: mocks.messageFindUnique, create: mocks.messageCreate },
    whatsappChat: { findFirst: mocks.chatFindFirst, upsert: mocks.chatUpsert, update: mocks.chatUpdate },
  }),
}));

const { recordOwnerEcho } = await import("@/lib/whatsapp/echo");
const { Prisma } = await import("@/generated/prisma/client");

const connection = { id: "conn1", userId: "user1", ownerPhone: null, user: { vegaWhatsapp: "527711364209" } };
const echo = { waMessageId: "wamid.E1", phoneNumberId: "1385032454686423", to: "5217711364208", text: "Ya voy", hasMedia: false };
const now = new Date("2026-12-02T18:00:00Z");

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.messageFindUnique.mockResolvedValue(null);
  mocks.messageCreate.mockResolvedValue({});
  mocks.chatFindFirst.mockResolvedValue({ id: "chat1" });
  mocks.chatUpsert.mockResolvedValue({ id: "chatNew" });
  mocks.chatUpdate.mockResolvedValue({});
});

describe("respuesta manual del socio (eco de coexistencia)", () => {
  it("guarda el mensaje como saliente del socio y marca el chat para el relevo", async () => {
    expect(await recordOwnerEcho(connection, echo, now)).toBe("recorded");
    expect(mocks.messageCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({ chatRowId: "chat1", waMessageId: "wamid.E1", direction: "outbound", senderType: "owner_app", status: "sent", text: "Ya voy" }),
    });
    expect(mocks.chatUpdate).toHaveBeenCalledWith({ where: { id: "chat1" }, data: { lastOwnerMessageAt: now } });
  });

  it("si no hay chat con ese contacto, lo crea ya marcado", async () => {
    mocks.chatFindFirst.mockResolvedValue(null);
    expect(await recordOwnerEcho(connection, echo, now)).toBe("recorded");
    expect(mocks.chatUpsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ phone: "5217711364208", lastOwnerMessageAt: now }) }));
    expect(mocks.chatUpdate).toHaveBeenCalledWith({ where: { id: "chatNew" }, data: { lastOwnerMessageAt: now } });
  });

  it("un mensaje que LYRA mandó por la API (ya guardado) no cuenta como respuesta manual", async () => {
    mocks.messageFindUnique.mockResolvedValue({ id: "out1" });
    expect(await recordOwnerEcho(connection, echo, now)).toBe("duplicate");
    expect(mocks.chatUpdate).not.toHaveBeenCalled();
  });

  it("un reintento de Meta (P2002) no marca el relevo dos veces", async () => {
    mocks.messageCreate.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "test" }));
    expect(await recordOwnerEcho(connection, echo, now)).toBe("duplicate");
    expect(mocks.chatUpdate).not.toHaveBeenCalled();
  });

  it("lo que el socio escribe a su propio número (chat con Vega) no activa el relevo, ni con el prefijo 521", async () => {
    expect(await recordOwnerEcho(connection, { ...echo, to: "5217711364209" }, now)).toBe("owner-chat");
    expect(mocks.messageCreate).not.toHaveBeenCalled();
  });

  it("ignora un eco sin número legible", async () => {
    expect(await recordOwnerEcho(connection, { ...echo, to: "abc" }, now)).toBe("ignored");
  });
});
