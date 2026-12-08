import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import * as content from "@/components/presentation/content";
import { compensationPlan, signupPlans } from "@/config/compensation-plan";

const pdfFile = path.join(process.cwd(), "public", content.presentationPdfPath.replace(/^\//, ""));

/** Todo el texto visible que sale del módulo de contenido. */
function allCopy(): string {
  const strings: string[] = [];
  const walk = (value: unknown) => {
    if (typeof value === "string") strings.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  walk(Object.values(content));
  return strings.join("\n");
}

describe("presentación LYRA · contenido", () => {
  it("tiene 12 diapositivas únicas que empiezan en la portada y cierran con la invitación", () => {
    const ids = content.slides.map((slide) => slide.id);
    expect(ids).toHaveLength(12);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe("portada");
    expect(ids.at(-1)).toBe("unete");
  });

  it("usa los precios, créditos y niveles reales de los planes", () => {
    expect(content.plans).toEqual(
      signupPlans.map((plan) => expect.objectContaining({ id: plan.id, price: plan.price, credits: plan.credits, levels: plan.levels })),
    );
  });

  it("toma los porcentajes del Bono Órbita de la configuración", () => {
    expect(content.orbitLevels.map((level) => level.percent / 100)).toEqual([...compensationPlan.unilevel]);
    expect(content.orbitTotalPercent).toBe(Math.round(compensationPlan.payoutCap * 100));
  });

  it("incluye el aviso de que no hay ingresos garantizados", () => {
    expect(content.earningsDisclaimer).toMatch(/no garantiza ingresos/i);
    expect(content.earningsDisclaimer).toMatch(/Términos/);
  });

  it("no promete ganancias ni inventa cifras o testimonios", () => {
    const copy = allCopy().replace(content.earningsDisclaimer, "");
    const banned = [
      /ingresos? garantizad/i,
      /ganancias? garantizad/i,
      /garantiza(mos)? (tus )?(ingresos|ganancias)/i,
      /hazte rico|hacerte rico|libertad financiera|ingreso pasivo/i,
      /gana(s|rás)? \$/i,
      /\b(miles|millones) de (usuarios|personas|socios)/i,
      /testimonio/i,
      /\d+\s*%\s*(de )?(rendimiento|retorno)/i,
    ];
    for (const pattern of banned) expect(copy).not.toMatch(pattern);
  });
});

describe("presentación LYRA · PDF", () => {
  it("existe en public/ y tiene una página 16:9 por diapositiva", () => {
    expect(existsSync(pdfFile)).toBe(true);
    const pdf = readFileSync(pdfFile).toString("latin1");
    expect(pdf.startsWith("%PDF-")).toBe(true);
    const pages = pdf.match(/\/Type\s*\/Page(?!s)/g) ?? [];
    expect(pages).toHaveLength(content.slides.length);
    const box = pdf.match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/);
    expect(box).not.toBeNull();
    const [width, height] = [Number(box?.[1]), Number(box?.[2])];
    expect(width / height).toBeCloseTo(16 / 9, 2);
  });
});
