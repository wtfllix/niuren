import { communityConfig } from "@/lib/community-sso";

export const dynamic = "force-dynamic";

export async function GET() {
  const config = communityConfig();
  let enabled = false;
  if (config && process.env.AUTH_ENABLED === "true") {
    try {
      const result = await fetch(`${config.origin}/api/niuren/ready`, {
        headers: { Authorization: `Bearer ${config.secret}` },
        cache: "no-store", redirect: "error", signal: AbortSignal.timeout(1500),
      });
      enabled = result.status === 204;
    } catch { /* Keep the entry hidden until the deployed community is ready. */ }
  }
  return Response.json({ enabled }, { headers: { "Cache-Control": "no-store" } });
}
