import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** Icono de Apple Touch: el PNG estático en /public (avatar redondo de Vega). */
export default async function AppleIcon() {
  const body = await readFile(join(process.cwd(), "public/apple-touch-icon.png"));
  return new Response(body, { headers: { "Content-Type": "image/png" } });
}
