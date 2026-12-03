import { describe, expect, it } from "vitest";

import { officeModes } from "@/config/brand";

describe("navegación del backoffice", () => {
  const items = officeModes[0].items;
  const labels = items.map((item) => item.label);

  it("incluye WhatsApp justo después de Vega, con enlace a /dashboard/whatsapp", () => {
    expect(labels).toEqual([
      "Inicio",
      "Vega",
      "WhatsApp",
      "Proyectos",
      "Marketplace",
      "Billetera",
      "Partners",
    ]);
    const whatsapp = items[labels.indexOf("WhatsApp")];
    expect(whatsapp.href).toBe("/dashboard/whatsapp");
  });
});
