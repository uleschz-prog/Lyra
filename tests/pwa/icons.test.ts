import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

import sharp from "sharp";
import { describe, expect, it } from "vitest";

const root = process.cwd();

describe("iconos de la app instalada", () => {
  const files = [
    { path: "public/apple-touch-icon.png", size: 180, alpha: false },
    { path: "public/favicon-32.png", size: 32, alpha: false },
    { path: "public/icon-192.png", size: 192, alpha: false },
    { path: "public/icon-512.png", size: 512, alpha: false },
    { path: "public/icon-maskable-512.png", size: 512, alpha: false },
  ] as const;

  it("tienen el tamaño y el fondo opaco esperados", async () => {
    for (const file of files) {
      const meta = await sharp(join(root, file.path)).metadata();
      expect(meta.width, file.path).toBe(file.size);
      expect(meta.height, file.path).toBe(file.size);
      expect(meta.hasAlpha, file.path).toBe(file.alpha);
    }
    expect(existsSync(join(root, "src/app/favicon.ico"))).toBe(true);
  });

  const ICON_BG = { r: 0x0b, g: 0x0a, b: 0x10 }; // --background modo oscuro / manifest background_color

  function isBackground(data: Buffer, i: number) {
    return Math.abs(data[i] - ICON_BG.r) <= 2 && Math.abs(data[i + 1] - ICON_BG.g) <= 2 && Math.abs(data[i + 2] - ICON_BG.b) <= 2;
  }

  it("el fondo de los iconos es el oscuro de LYRA (#0B0A10), no negro puro", async () => {
    for (const file of files) {
      const { data, info } = await sharp(join(root, file.path)).raw().toBuffer({ resolveWithObject: true });
      const i = 0; // esquina
      expect([data[i], data[i + 1], data[i + 2]], file.path).toEqual([ICON_BG.r, ICON_BG.g, ICON_BG.b]);
      void info;
    }
  });

  it("el icono maskable cabe entero en la zona segura circular (80 %)", async () => {
    const { data, info } = await sharp(join(root, "public/icon-maskable-512.png")).raw().toBuffer({ resolveWithObject: true });
    const cx = info.width / 2;
    const cy = info.height / 2;
    const safeR = info.width * 0.8 * 0.5;
    let outside = 0;
    for (let y = 0; y < info.height; y++) {
      for (let x = 0; x < info.width; x++) {
        const i = (y * info.width + x) * info.channels;
        if (!isBackground(data, i)) {
          if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > safeR) outside++;
        }
      }
    }
    expect(outside).toBe(0);
  });

  it("favicon.ico incluye 16, 32, 48 y 256 px", () => {
    const buf = readFileSync(join(root, "src/app/favicon.ico"));
    expect(buf.readUInt16LE(2)).toBe(1);
    const count = buf.readUInt16LE(4);
    const sizes = [];
    for (let i = 0; i < count; i++) {
      const o = 6 + i * 16;
      sizes.push(buf[o] === 0 ? 256 : buf[o]);
    }
    expect(sizes).toEqual([16, 32, 48, 256]);
  });
});
