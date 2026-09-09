import { NextResponse } from "next/server";
import { isSupportedImageType, MAX_IMAGE_SIZE, storeHomePromotionImage, storePersonImage, storeRankingImage, storeTimelineEventImage, storeVideoImage } from "@/lib/local-image-storage";
import { isLocalSameOriginRequest } from "@/lib/maintenance-security";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isLocalSameOriginRequest(request)) {
    return NextResponse.json({ error: "此接口仅允许本机开发环境访问。" }, { status: 404 });
  }

  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_IMAGE_SIZE + 100_000) {
    return NextResponse.json({ error: "图片不能超过 5MB。" }, { status: 413 });
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const slug = String(formData.get("slug") ?? "");
    const imageName = String(formData.get("name") ?? "");
    const collection = String(formData.get("collection") ?? "people");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "请选择图片文件。" }, { status: 400 });
    }
    if (!isSupportedImageType(file.type)) {
      return NextResponse.json({ error: "只支持 JPG、PNG、WebP 或 AVIF 图片。" }, { status: 400 });
    }
    if (!file.size || file.size > MAX_IMAGE_SIZE) {
      return NextResponse.json({ error: "图片不能超过 5MB。" }, { status: 413 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const storeImage = collection === "events"
      ? storeTimelineEventImage
      : collection === "videos"
        ? storeVideoImage
        : collection === "ranking"
          ? storeRankingImage
          : collection === "home-promotions"
            ? storeHomePromotionImage
            : storePersonImage;
    const storedPath = await storeImage({ bytes, mimeType: file.type, slug, imageName });
    return NextResponse.json({ ok: true, path: storedPath });
  } catch (error) {
    const message = error instanceof Error ? error.message : "图片上传失败。";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
