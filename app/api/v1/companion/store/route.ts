import { NextRequest } from "next/server";
import { accountSession } from "@/lib/account-server";
import { companionFailure, companionReply } from "@/lib/companion/http";
import { storeState } from "@/lib/companions/service";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  try { return companionReply(await storeState(await accountSession(request.headers))); }
  catch (error) { return companionFailure(error); }
}
