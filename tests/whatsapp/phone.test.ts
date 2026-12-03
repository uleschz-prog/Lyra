import { describe, expect, it } from "vitest";

import { canonicalPhone, formatPhone, parseContactPhone, phoneVariants, samePhone, sendRecipient } from "@/lib/whatsapp/phone";

describe("forma canónica de números", () => {
  it("México: el 521 viejo y el 52 vigente son el mismo número", () => {
    expect(canonicalPhone("5217711364208")).toBe("527711364208");
    expect(canonicalPhone("527711364208")).toBe("527711364208");
    expect(canonicalPhone("+52 1 771 136 4208")).toBe("527711364208");
    expect(canonicalPhone("+52 771 136 4208")).toBe("527711364208");
    expect(canonicalPhone("00 52 1 771 136 4208")).toBe("527711364208");
  });

  it("no toca números de otros países ni 52 + 1 con otra longitud", () => {
    expect(canonicalPhone("14155550123")).toBe("14155550123");
    expect(canonicalPhone("5491155551234")).toBe("5491155551234");
    expect(canonicalPhone("52155512345")).toBe("52155512345"); // 11 dígitos: no es el formato 521 + 10
    expect(canonicalPhone("")).toBe("");
    expect(canonicalPhone(undefined)).toBe("");
    expect(canonicalPhone("1234567890123456")).toBe("");
  });

  it("samePhone compara por forma canónica", () => {
    expect(samePhone("5217711364208", "527711364208")).toBe(true);
    expect(samePhone("527711364208", "527711364209")).toBe(false);
    expect(samePhone("", "")).toBe(false);
  });

  it("phoneVariants devuelve las dos formas de México para buscar chats guardados", () => {
    expect(new Set(phoneVariants("527711364208"))).toEqual(new Set(["527711364208", "5217711364208"]));
    expect(new Set(phoneVariants("5217711364208"))).toEqual(new Set(["527711364208", "5217711364208"]));
    expect(phoneVariants("14155550123")).toEqual(["14155550123"]);
    expect(phoneVariants("")).toEqual([]);
  });

  it("sendRecipient manda México como 52 + 10 dígitos", () => {
    expect(sendRecipient("5217711364208")).toBe("527711364208");
    expect(sendRecipient("14155550123")).toBe("14155550123");
  });

  it("formatPhone muestra +52 771 136 4208", () => {
    expect(formatPhone("5217711364208")).toBe("+52 771 136 4208");
    expect(formatPhone("14155550123")).toBe("+14155550123");
  });
});

describe("número escrito por el socio", () => {
  it("acepta formatos comunes y asume México con 10 dígitos", () => {
    expect(parseContactPhone("+52 771 136 4208")).toEqual({ ok: true, phone: "527711364208" });
    expect(parseContactPhone("771 136 4208")).toEqual({ ok: true, phone: "527711364208" });
    expect(parseContactPhone("(771) 136-4208")).toEqual({ ok: true, phone: "527711364208" });
    expect(parseContactPhone("5217711364208")).toEqual({ ok: true, phone: "527711364208" });
    expect(parseContactPhone("+1 415 555 0123")).toEqual({ ok: true, phone: "14155550123" });
  });

  it("rechaza vacíos, letras y longitudes imposibles", () => {
    expect(parseContactPhone("").ok).toBe(false);
    expect(parseContactPhone("   ").ok).toBe(false);
    expect(parseContactPhone("hola 7711364208").ok).toBe(false);
    expect(parseContactPhone("1234567").ok).toBe(false);
    expect(parseContactPhone("1".repeat(16)).ok).toBe(false);
    expect(parseContactPhone("+52 771 136 420").ok).toBe(false); // México con 9 dígitos
    expect(parseContactPhone(42).ok).toBe(false);
  });
});
