/**
 * Regenera los iconos de la PWA y las pantallas de arranque iOS
 * a partir de scripts/vega-redonda.svg (avatar redondo de Vega).
 *
 *   node scripts/generate-app-icons.mjs
 *
 * El logo de Lyra en la interfaz y la landing no se toca.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const svgPath = join(root, "scripts/vega-redonda.svg");
const publicDir = join(root, "public");

// Arte: lienzo 1024, círculo r=380 centrado en (540, 560).
const SRC = 1024;
const FACE_CX = 540;
const FACE_CY = 560;
const FACE_R = 380;
const FACE = FACE_R * 2;
const FACE_LEFT = FACE_CX - FACE_R;
const FACE_TOP = FACE_CY - FACE_R;

// Fondo del modo oscuro de LYRA: --background en src/app/globals.css (.dark)
// y background_color en src/app/manifest.ts.
const ICON_BG = "#0B0A10";
const MASKABLE_SAFE = 0.8;

function icoFromPngs(images) {
  const count = images.length;
  let offset = 6 + 16 * count;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);
  const entries = [];
  const payloads = [];
  for (const { width, height, png } of images) {
    const entry = Buffer.alloc(16);
    entry[0] = width >= 256 ? 0 : width;
    entry[1] = height >= 256 ? 0 : height;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    payloads.push(png);
    offset += png.length;
  }
  return Buffer.concat([header, ...entries, ...payloads]);
}

async function circleMasked(buffer, size) {
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`,
  );
  return sharp(buffer)
    .resize(size, size)
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
}

async function main() {
  const svg = readFileSync(svgPath);
  const master = await sharp(svg, { density: 192 }).resize(SRC, SRC).png().toBuffer();
  const faceSquare = await sharp(master)
    .extract({ left: FACE_LEFT, top: FACE_TOP, width: FACE, height: FACE })
    .png()
    .toBuffer();

  async function icon(size, file, { flatten = ICON_BG } = {}) {
    const out = join(publicDir, file);
    let pipeline = sharp(master).resize(size, size);
    if (flatten) pipeline = pipeline.flatten({ background: flatten }).removeAlpha();
    await pipeline.png().toFile(out);
    return out;
  }

  await icon(180, "apple-touch-icon.png");
  await icon(32, "favicon-32.png");
  await icon(192, "icon-192.png");
  await icon(512, "icon-512.png");

  const maskableSize = 512;
  // Un poco dentro de la zona segura circular (diámetro 80 %) para el antialias.
  const safePx = 400; // (512 - 400) / 2 = 56, márgenes iguales
  const inset = (maskableSize - safePx) / 2;
  const faceForMask = await sharp(faceSquare).resize(safePx, safePx).png().toBuffer();
  await sharp({
    create: { width: maskableSize, height: maskableSize, channels: 3, background: ICON_BG },
  })
    .composite([{ input: faceForMask, left: inset, top: inset }])
    .flatten({ background: ICON_BG })
    .removeAlpha()
    .png()
    .toFile(join(publicDir, "icon-maskable-512.png"));

  const icoSizes = [16, 32, 48, 256];
  const icoImages = [];
  for (const size of icoSizes) {
    // Next/Turbopack exige PNG en RGBA dentro del .ico
    const png = await sharp(master).resize(size, size).flatten({ background: ICON_BG }).ensureAlpha().png().toBuffer();
    icoImages.push({ width: size, height: size, png });
  }
  writeFileSync(join(root, "src/app/favicon.ico"), icoFromPngs(icoImages));

  const splashDir = join(publicDir, "splash");
  mkdirSync(splashDir, { recursive: true });
  const splashNames = [
    "640x1136",
    "750x1334",
    "1136x640",
    "1170x2532",
    "1179x2556",
    "1284x2778",
    "1290x2796",
    "1334x750",
    "2532x1170",
    "2556x1179",
    "2778x1284",
    "2796x1290",
  ];
  // El logo anterior ocupaba ~38 % del lado corto; mantenemos esa proporción con la cara de Vega.
  for (const name of splashNames) {
    const [w, h] = name.split("x").map(Number);
    const diameter = Math.round(Math.min(w, h) * 0.38);
    const face = await circleMasked(faceSquare, diameter);
    await sharp({
      create: { width: w, height: h, channels: 3, background: ICON_BG },
    })
      .composite([
        {
          input: face,
          left: Math.round((w - diameter) / 2),
          top: Math.round((h - diameter) / 2),
        },
      ])
      .png()
      .toFile(join(splashDir, `${name}.png`));
  }

  console.log("iconos y splash regenerados");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
