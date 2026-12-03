import { readFile } from "node:fs/promises";
import { join } from "node:path";

const files: Record<string, string> = {
  "192": "icon-192.png",
  "512": "icon-512.png",
  "maskable-512": "icon-maskable-512.png",
};

export async function GET(_request: Request, { params }: { params: Promise<{ variant: string }> }) {
  const file = files[(await params).variant];
  if (!file) return new Response("Not found", { status: 404 });
  const body = await readFile(join(process.cwd(), "public", file));
  return new Response(body, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=86400, immutable",
    },
  });
}
