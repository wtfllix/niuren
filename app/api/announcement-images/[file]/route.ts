import fs from "node:fs/promises";
import { announcementImagePath } from "@/lib/announcement-images";

export const runtime = "nodejs";
export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  try {
    const { file } = await context.params;
    const bytes = await fs.readFile(announcementImagePath(file));
    return new Response(bytes, { headers: {
      "Content-Type": "image/webp", "Content-Length": String(bytes.length),
      "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff",
    } });
  } catch { return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } }); }
}
