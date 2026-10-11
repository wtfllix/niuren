import { NextRequest } from "next/server";
import { companionRepository } from "@/lib/companion/server";
import { getCompanionLiveAuthority } from "@/lib/companion/live-status";
import { companionHeartbeatSchema, companionIdSchema, companionFailure, companionReply, companionWriteRequest } from "@/lib/companion/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { session, body } = await companionWriteRequest(request, "heartbeat", companionHeartbeatSchema);
    const id = companionIdSchema.parse((await context.params).id);
    const authority = await getCompanionLiveAuthority();
    return companionReply(await companionRepository().heartbeat(session, id, body.seq, authority));
  } catch (error) { return companionFailure(error); }
}
