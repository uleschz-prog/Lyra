export type WhatsappKnowledgeDocument = {
  id: string;
  name: string;
  content: string;
};

export type WhatsappAgentInstructions = {
  instructions: string;
  documents: WhatsappKnowledgeDocument[];
};

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

const STORAGE_PREFIX = "lyra-whatsapp-agent:v1\n";
export const MAX_WHATSAPP_INSTRUCTIONS_CHARS = 24_000;
export const MAX_WHATSAPP_KNOWLEDGE_FILES = 4;
export const MAX_WHATSAPP_KNOWLEDGE_CHARS = 12_000;
export const MAX_WHATSAPP_KNOWLEDGE_TOTAL_CHARS = 24_000;
export const MAX_WHATSAPP_KNOWLEDGE_FILE_BYTES = 450_000;

function cleanText(value: unknown) {
  return typeof value === "string" ? value.replace(/\u0000/g, "").trim() : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function parseWhatsappAgentInstructions(raw: string): WhatsappAgentInstructions {
  if (!raw.startsWith(STORAGE_PREFIX)) return { instructions: raw, documents: [] };

  try {
    const parsed: unknown = JSON.parse(raw.slice(STORAGE_PREFIX.length));
    if (!isRecord(parsed) || parsed.version !== 1 || typeof parsed.instructions !== "string" || !Array.isArray(parsed.documents)) {
      return { instructions: raw, documents: [] };
    }
    const documents = parsed.documents.flatMap((entry): WhatsappKnowledgeDocument[] => {
      if (!isRecord(entry) || typeof entry.id !== "string" || typeof entry.name !== "string" || typeof entry.content !== "string") return [];
      return [{ id: entry.id, name: entry.name, content: entry.content }];
    });
    return { instructions: parsed.instructions, documents };
  } catch {
    return { instructions: raw, documents: [] };
  }
}

export function serializeWhatsappAgentInstructions(raw: unknown): Result<{ serialized: string; configuration: WhatsappAgentInstructions }> {
  if (!isRecord(raw)) return { ok: false, error: "Las instrucciones no tienen un formato válido." };
  if (typeof raw.instructions !== "string") return { ok: false, error: "Escribe las instrucciones en texto." };

  const instructions = cleanText(raw.instructions);
  if (instructions.length > MAX_WHATSAPP_INSTRUCTIONS_CHARS) {
    return { ok: false, error: `Las instrucciones admiten hasta ${MAX_WHATSAPP_INSTRUCTIONS_CHARS.toLocaleString("es-MX")} caracteres.` };
  }
  if (!Array.isArray(raw.documents) || raw.documents.length > MAX_WHATSAPP_KNOWLEDGE_FILES) {
    return { ok: false, error: `Puedes agregar hasta ${MAX_WHATSAPP_KNOWLEDGE_FILES} archivos de referencia.` };
  }

  let totalChars = 0;
  const documents: WhatsappKnowledgeDocument[] = [];
  for (const entry of raw.documents) {
    if (!isRecord(entry)) return { ok: false, error: "Uno de los archivos de referencia no es válido." };
    const id = cleanText(entry.id);
    const name = cleanText(entry.name).slice(0, 120);
    const content = cleanText(entry.content);
    if (!/^[\w-]{6,80}$/.test(id) || !name || !content) {
      return { ok: false, error: "Uno de los archivos de referencia no tiene nombre o contenido válido." };
    }
    if (content.length > MAX_WHATSAPP_KNOWLEDGE_CHARS) {
      return { ok: false, error: `El contenido de «${name}» supera el límite permitido.` };
    }
    totalChars += content.length;
    documents.push({ id, name, content });
  }
  if (totalChars > MAX_WHATSAPP_KNOWLEDGE_TOTAL_CHARS) {
    return { ok: false, error: "El contenido total de los archivos de referencia supera el límite permitido." };
  }

  const configuration = { instructions, documents };
  const serialized = instructions || documents.length
    ? `${STORAGE_PREFIX}${JSON.stringify({ version: 1, ...configuration })}`
    : "";
  return { ok: true, value: { serialized, configuration } };
}

export function isWhatsappKnowledgeFile(name: string) {
  return /\.(txt|md|csv|json|docx|xlsx)$/i.test(name);
}

export function isWhatsappImportFile(name: string) {
  return isWhatsappKnowledgeFile(name) || /\.(pdf|png|jpe?g|webp|gif)$/i.test(name);
}

export function explicitlyRequestsWhatsappAgentUpdate(message: string) {
  const normalized = message.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  const asksToChange = /\b(?:agreg\w*|anad\w*|incorpor\w*|import\w*|actualiz\w*|configur\w*|guard\w*|sub\w*|cambi\w*|modific\w*|aplic\w*|pon\w*|met\w*|usa\w*|utiliz\w*)\b/.test(normalized);
  const mentionsWhatsapp = /\bwhats\s*app\b/.test(normalized);
  return asksToChange && mentionsWhatsapp;
}
