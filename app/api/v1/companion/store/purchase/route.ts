import { NextRequest } from "next/server";
import { companionFailure, companionReply } from "@/lib/companion/http";
import { storeWriteRequest } from "@/lib/companions/http";
import { storeRepository, storeState } from "@/lib/companions/service";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  try {
    const { session, body } = await storeWriteRequest(request);
    const result = await storeRepository().purchase(session, body.companionId);
    return companionReply({ ...await storeState(session), ...result });
  } catch (error) { return companionFailure(error); }
}
