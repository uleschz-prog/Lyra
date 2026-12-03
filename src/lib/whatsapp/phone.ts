/**
 * Números de WhatsApp: forma canónica y variantes equivalentes.
 *
 * El `wa_id` que manda Meta puede variar para México: celulares como `521` + 10 dígitos (formato viejo)
 * o `52` + 10 dígitos (formato vigente desde 2019). Para comparar contactos, reglas y chats usamos
 * siempre la forma canónica (solo dígitos, con código de país; México = 52 + 10 dígitos) y buscamos en
 * la base por todas las variantes equivalentes.
 *
 * Solo se corrige el caso de México. Para los demás países, los números coinciden dígito por dígito.
 */

const MX_LEGACY_MOBILE = /^521(\d{10})$/;
const MX_NATIONAL = /^52\d{10}$/;

/** Solo dígitos (máx. 15, el límite de E.164). */
function digitsOf(value: unknown) {
  return typeof value === "string" ? value.replace(/\D/g, "") : "";
}

/** Forma canónica de un número que viene de Meta o de la base de datos. Cadena vacía si no es un número. */
export function canonicalPhone(value: unknown) {
  const digits = digitsOf(value).replace(/^0{2}/, "");
  if (!digits || digits.length > 15) return "";
  const legacy = MX_LEGACY_MOBILE.exec(digits);
  return legacy ? `52${legacy[1]}` : digits;
}

/** Todas las formas en que Meta puede escribir el mismo número (para buscar chats ya guardados). */
export function phoneVariants(value: unknown) {
  const canonical = canonicalPhone(value);
  if (!canonical) return [];
  const variants = new Set([canonical, digitsOf(value)]);
  if (MX_NATIONAL.test(canonical)) variants.add(`521${canonical.slice(2)}`);
  variants.delete("");
  return [...variants];
}

/** `true` si dos textos son el mismo número de WhatsApp. */
export function samePhone(a: unknown, b: unknown) {
  const left = canonicalPhone(a);
  return left !== "" && left === canonicalPhone(b);
}

export type ParsedContactPhone = { ok: true; phone: string } | { ok: false; error: string };

/**
 * Número escrito por el socio en la lista de contactos. Acepta «+52 771 136 4208», «771 136 4208»
 * (10 dígitos: se asume México), «5217711364208» o un número internacional con código de país.
 */
export function parseContactPhone(input: unknown): ParsedContactPhone {
  const text = typeof input === "string" ? input.trim() : "";
  if (!text) return { ok: false, error: "Escribe un número de teléfono." };
  if (/[a-z]/i.test(text)) return { ok: false, error: "El número solo puede tener dígitos, espacios, guiones y el signo +." };
  const digits = digitsOf(text).replace(/^0{2}/, "");
  if (digits.length < 8 || digits.length > 15) {
    return { ok: false, error: "El número debe tener entre 8 y 15 dígitos, con código de país (por ejemplo +52 771 136 4208)." };
  }
  if (digits.length === 10 && !text.trim().startsWith("+")) return { ok: true, phone: `52${digits}` };
  const canonical = canonicalPhone(digits);
  if (!canonical) return { ok: false, error: "No pudimos leer ese número." };
  if (canonical.startsWith("52") && canonical.length !== 12) {
    return { ok: false, error: "Los números de México llevan 10 dígitos después del 52." };
  }
  return { ok: true, phone: canonical };
}

/** Para mostrar en pantalla: +52 771 136 4208. */
export function formatPhone(phone: string) {
  const canonical = canonicalPhone(phone);
  if (MX_NATIONAL.test(canonical)) return `+52 ${canonical.slice(2, 5)} ${canonical.slice(5, 8)} ${canonical.slice(8)}`;
  return canonical ? `+${canonical}` : phone;
}

/** Destinatario para enviar por la API: México siempre 52 + 10 dígitos (Meta recomienda no mandar el «1»). */
export function sendRecipient(value: unknown) {
  return canonicalPhone(value);
}
