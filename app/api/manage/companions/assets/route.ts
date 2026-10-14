import { NextRequest } from "next/server";
import { companionReply, companionFailure } from "@/lib/companion/http";
import { assertStoreOrigin, requireStoreAdmin } from "@/lib/companions/http";
import { assetKeys, MAX_COMPANION_IMAGE_BYTES, uploadCompanionAsset, type CompanionAssetKey } from "@/lib/companions/assets";
import { CompanionError } from "@/lib/companion/config";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  try {
    await requireStoreAdmin(request);
    assertStoreOrigin(request);
    if (Number(request.headers.get("content-length") || 0) > MAX_COMPANION_IMAGE_BYTES + 16384) throw new CompanionError("上传过大。", 413);
    const form = await request.formData();
    const id = form.get("companionId"), key = form.get("key"), file = form.get("file");
    if (typeof id !== "string" || typeof key !== "string" || !assetKeys.includes(key as CompanionAssetKey) || !(file instanceof File)) throw new CompanionError("上传内容无效。");
    try { return companionReply(await uploadCompanionAsset(id, key as CompanionAssetKey, file)); }
    catch (error) { throw new CompanionError(error instanceof Error ? error.message : "素材上传失败。"); }
  } catch (error) { return companionFailure(error); }
}
