import { NextRequest } from "next/server";
import { companionReply, companionFailure } from "@/lib/companion/http";
import { requireStoreAdmin, storeJsonBody } from "@/lib/companions/http";
import { readCatalog } from "@/lib/companions/catalog";
import { manageCompanionSchema, saveManagedCompanion } from "@/lib/companions/manage";
import { storeRepository } from "@/lib/companions/service";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  try {
    await requireStoreAdmin(request);
    const page = Math.max(1, Math.min(100000, Number(request.nextUrl.searchParams.get("page")) || 1));
    if (!Number.isInteger(page)) return companionReply({ error: "页码无效。" }, 400);
    return companionReply({ ...await readCatalog(), ...await storeRepository().purchaseRecords(page) });
  } catch (error) { return companionFailure(error); }
}
export async function POST(request: NextRequest) {
  try {
    await requireStoreAdmin(request);
    return companionReply(await saveManagedCompanion(manageCompanionSchema.parse(await storeJsonBody(request))));
  } catch (error) { return companionFailure(error); }
}
