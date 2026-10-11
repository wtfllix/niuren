import { NextRequest } from "next/server";
import { companionRepository } from "@/lib/companion/server";
import { getCompanionLiveAuthority } from "@/lib/companion/live-status";
import { companionCreateSchema, companionFailure, companionReply, companionWriteRequest } from "@/lib/companion/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const { session, body } = await companionWriteRequest(request, "create", companionCreateSchema);
    const authority = await getCompanionLiveAuthority();
    return companionReply(await companionRepository().createSession(session, body.creationKey, authority));
  } catch (error) { return companionFailure(error); }
}
