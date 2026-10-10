import { readFile } from "node:fs/promises";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-static";

export async function GET() {
  const script = await readFile(path.join(process.cwd(), "scripts/userscripts/niu123-huya-checkin.user.js"), "utf8");
  return new Response(script, { headers: {
    "Content-Type": "application/javascript; charset=utf-8",
    "Content-Disposition": 'attachment; filename="niu123-huya-checkin.user.js"',
    "Cache-Control": "public, max-age=300",
  } });
}
