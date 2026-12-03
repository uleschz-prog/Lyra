import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  messageCreate: vi.fn(),
  messageFindFirst: vi.fn(),
  messageUpdate: vi.fn(),
  connectionUpdate: vi.fn(),
  chatFindFirst: vi.fn(),
  connectionFindFirst: vi.fn(),
  resolveConnection: vi.fn(),
  processWhatsappMessage: vi.fn(),
  recordOwnerEcho: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  getPrisma: () => ({
    whatsappConnection: { findMany: mocks.findMany, update: mocks.connectionUpdate, findFirst: mocks.connectionFindFirst },
    whatsappMessage: { create: mocks.messageCreate, findFirst: mocks.messageFindFirst, update: mocks.messageUpdate },
    whatsappChat: { findFirst: mocks.chatFindFirst },
  }),
}));
vi.mock("@/lib/whatsapp/process", () => ({
  resolveConnection: mocks.resolveConnection,
  processWhatsappMessage: mocks.processWhatsappMessage,
}));
vi.mock("@/lib/whatsapp/echo", () => ({ recordOwnerEcho: mocks.recordOwnerEcho }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => Promise<unknown>) => void task(),
}));

const { encryptWhatsappToken, metaSignature, mintWebhookVerifyToken } = await import("@/lib/whatsapp/crypto");
const { GET, POST } = await import("@/app/api/whatsapp/webhook/route");
const { sendMetaWhatsapp } = await import("@/lib/whatsapp/meta-business");

const PN_A = "111111111111111";
const PN_B = "222222222222222";

function inboundPayload(phoneNumberId: string, id = "wamid.IN1") {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "WABA",
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: phoneNumberId },
              messages: [{ from: "5215522222222", id, text: { body: "hola" }, type: "text" }],
              statuses: [{ id: "wamid.OUT1", status: "read" }],
            },
          },
        ],
      },
    ],
  };
}

function post(body: unknown, secret: string | null) {
  const raw = JSON.stringify(body);
  return new Request("https://lyra.test/api/whatsapp/webhook", {
    method: "POST",
    body: raw,
    headers: secret ? { "x-hub-signature-256": metaSignature(secret, raw) } : {},
  });
}

const connection = (id: string, phoneNumberId: string) => ({ id, userId: `user-${id}`, phoneNumberId });

beforeEach(() => {
  vi.stubEnv("WHATSAPP_TOKEN_ENCRYPTION_KEY", "ab".repeat(32));
  vi.stubEnv("WHATSAPP_APP_SECRET", "lyra-secret");
  vi.stubEnv("WHATSAPP_VERIFY_TOKEN", "global-verify");
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.findMany.mockResolvedValue([]);
  mocks.messageCreate.mockResolvedValue({ id: "row1" });
  mocks.messageUpdate.mockResolvedValue({});
  mocks.messageFindFirst.mockResolvedValue(null);
  mocks.connectionUpdate.mockResolvedValue({});
  mocks.processWhatsappMessage.mockResolvedValue(undefined);
  mocks.recordOwnerEcho.mockResolvedValue("recorded");
  mocks.resolveConnection.mockImplementation(async (pn: string) => (pn === PN_A ? connection("A", PN_A) : pn === PN_B ? connection("B", PN_B) : null));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GET /api/whatsapp/webhook", () => {
  const get = (token: string) =>
    GET(new Request(`https://lyra.test/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(token)}&hub.challenge=12345`));

  it("responde el challenge con el token global o uno de conexión", async () => {
    expect(await (await get("global-verify")).text()).toBe("12345");
    expect((await get(mintWebhookVerifyToken())).status).toBe(200);
  });

  it("rechaza tokens desconocidos", async () => {
    expect((await get("cualquiera")).status).toBe(403);
  });
});

describe("POST /api/whatsapp/webhook", () => {
  it("401 sin firma o con firma inválida", async () => {
    expect((await POST(post(inboundPayload(PN_A), null))).status).toBe(401);
    expect((await POST(post(inboundPayload(PN_A), "otro"))).status).toBe(401);
    expect(mocks.messageCreate).not.toHaveBeenCalled();
  });

  it("firma de LYRA: guarda y procesa el mensaje del número correcto", async () => {
    const response = await POST(post(inboundPayload(PN_A), "lyra-secret"));
    expect(response.status).toBe(200);
    expect(mocks.messageCreate).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ connectionId: "A", waMessageId: "wamid.IN1", direction: "inbound" }) }));
    expect(mocks.processWhatsappMessage).toHaveBeenCalledWith("A", expect.objectContaining({ waMessageId: "wamid.IN1" }), "row1");
  });

  it("firma con el App Secret del socio: solo procesa su número", async () => {
    mocks.findMany.mockResolvedValue([{ phoneNumberId: PN_A, appSecretEncrypted: encryptWhatsappToken("secreto-a") }]);
    expect((await POST(post(inboundPayload(PN_A), "secreto-a"))).status).toBe(200);
    expect(mocks.messageCreate).toHaveBeenCalledTimes(1);

    // Mismo secreto, pero el payload dice ser de otro número: no se procesa.
    mocks.messageCreate.mockClear();
    mocks.findMany.mockResolvedValue([{ phoneNumberId: PN_A, appSecretEncrypted: encryptWhatsappToken("secreto-a") }]);
    const spoof = inboundPayload(PN_B);
    spoof.entry.push(inboundPayload(PN_A).entry[0]);
    const response = await POST(post(spoof, "secreto-a"));
    expect(response.status).toBe(200);
    expect(mocks.messageCreate).toHaveBeenCalledTimes(1);
    expect(mocks.messageCreate.mock.calls[0][0].data.connectionId).toBe("A");
  });

  it("idempotente: un reintento de Meta (P2002) no se procesa dos veces", async () => {
    const { Prisma } = await import("@/generated/prisma/client");
    mocks.messageCreate.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "test" }));
    expect((await POST(post(inboundPayload(PN_A), "lyra-secret"))).status).toBe(200);
    expect(mocks.processWhatsappMessage).not.toHaveBeenCalled();
  });

  it("estados: solo de la conexión dueña y sin retroceder", async () => {
    mocks.messageFindFirst.mockResolvedValue({ id: "out1", status: "delivered" });
    await POST(post(inboundPayload(PN_A), "lyra-secret"));
    expect(mocks.messageFindFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ connectionId: "A", waMessageId: "wamid.OUT1" }) }));
    expect(mocks.messageUpdate).toHaveBeenCalledWith({ where: { id: "out1" }, data: { status: "read" } });

    mocks.messageUpdate.mockClear();
    mocks.messageFindFirst.mockResolvedValue({ id: "out1", status: "read" });
    const late = inboundPayload(PN_A, "wamid.IN2");
    late.entry[0].changes[0].value.statuses = [{ id: "wamid.OUT1", status: "delivered" }];
    await POST(post(late, "lyra-secret"));
    expect(mocks.messageUpdate).not.toHaveBeenCalled();
  });
});

function echoPayload(phoneNumberId: string) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "WABA",
        changes: [
          {
            field: "smb_message_echoes",
            value: {
              metadata: { phone_number_id: phoneNumberId },
              message_echoes: [{ from: "5217711364208", to: "5215500000001", id: "wamid.ECHO1", type: "text", text: { body: "Ya voy" } }],
            },
          },
        ],
      },
    ],
  };
}

describe("POST /api/whatsapp/webhook: ecos de coexistencia", () => {
  it("firma válida: registra la respuesta manual en la conexión dueña del número y no invoca a Vega", async () => {
    expect((await POST(post(echoPayload(PN_A), "lyra-secret"))).status).toBe(200);
    expect(mocks.recordOwnerEcho).toHaveBeenCalledWith(expect.objectContaining({ id: "A" }), expect.objectContaining({ waMessageId: "wamid.ECHO1", to: "5215500000001" }));
    expect(mocks.processWhatsappMessage).not.toHaveBeenCalled();
    expect(mocks.messageCreate).not.toHaveBeenCalled();
  });

  it("firma de un socio sobre el número de otro: el eco no se registra (anti-suplantación)", async () => {
    mocks.findMany.mockResolvedValue([{ phoneNumberId: PN_A, appSecretEncrypted: encryptWhatsappToken("secreto-a") }]);
    // La firma es válida para el socio A, pero el payload habla del número de B: se ignora sin registrar nada.
    expect((await POST(post(echoPayload(PN_B), "secreto-a"))).status).toBe(200);
    expect(mocks.recordOwnerEcho).not.toHaveBeenCalled();
  });

  it("sin firma válida: 401 y no se registra nada", async () => {
    expect((await POST(post(echoPayload(PN_A), "otro"))).status).toBe(401);
    expect(mocks.recordOwnerEcho).not.toHaveBeenCalled();
  });
});

describe("sendMetaWhatsapp: ventana de 24 horas", () => {
  beforeEach(() => {
    mocks.connectionFindFirst.mockResolvedValue({
      id: "A",
      userId: "user-A",
      phoneNumberId: PN_A,
      wabaId: "333333333333333",
      accessTokenEncrypted: encryptWhatsappToken("EAAGtokenvalido1234567890"),
      appSecretEncrypted: null,
      tokenExpiresAt: null,
      status: "active",
    });
  });

  it("bloquea texto libre fuera de la ventana sin llamar a Meta", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    mocks.chatFindFirst.mockResolvedValue({ lastInboundAt: new Date(Date.now() - 25 * 3_600_000) });
    const result = await sendMetaWhatsapp("user-A", "5215522222222", { text: "hola" });
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.error).toContain("24 horas");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("permite texto dentro de la ventana", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ messages: [{ id: "wamid.OK" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    mocks.chatFindFirst.mockResolvedValue({ lastInboundAt: new Date(Date.now() - 3_600_000) });
    const result = await sendMetaWhatsapp("user-A", "5215522222222", { text: "hola" });
    expect(result.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
