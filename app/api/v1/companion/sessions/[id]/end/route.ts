import { NextRequest } from "next/server";
import { companionRepository } from "@/lib/companion/server";
import { companionEndSchema, companionIdSchema, companionFailure, companionReply, companionWriteRequest } from "@/lib/companion/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { session } = await companionWriteRequest(request, "end", companionEndSchema);
    const id = companionIdSchema.parse((await context.params).id);
    return companionReply(await companionRepository().endSession(session, id));
  } catch (error) { return companionFailure(error); }
}
