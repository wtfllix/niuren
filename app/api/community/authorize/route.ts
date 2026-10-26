import { accountSession } from "@/lib/account-server";
import { communityConfig, communityTicket, validCommunityState } from "@/lib/community-sso";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
  const config = communityConfig();
  if (!config) return new Response("社区暂未开放。", { status: 503, headers });
  const state = new URL(request.url).searchParams.get("state");
  if (!validCommunityState(state)) return new Response("无效的登录请求。", { status: 400, headers });
  const session = await accountSession(request.headers);
  if (!session) return new Response(null, { status: 303, headers: { ...headers, Location: `${config.issuer}/community` } });
  const callback = new URL("/api/niuren/callback", config.origin);
  callback.searchParams.set("ticket", await communityTicket(session, state, config));
  return new Response(null, { status: 303, headers: { ...headers, Location: callback.toString() } });
}
