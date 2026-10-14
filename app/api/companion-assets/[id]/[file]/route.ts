import fs from "node:fs/promises";
import { assetPath } from "@/lib/companions/assets";
export const runtime = "nodejs";
export async function GET(_request: Request, context: { params: Promise<{ id: string; file: string }> }) {
  try {
    const { id, file } = await context.params;
    const bytes = await fs.readFile(assetPath(id, file));
    return new Response(bytes, { headers: {
      "Content-Type": "image/webp", "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff", "Content-Length": String(bytes.length),
    } });
  } catch { return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } }); }
}
