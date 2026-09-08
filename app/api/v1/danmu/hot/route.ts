import { NextRequest, NextResponse } from "next/server";
import { DanmuApiError, getDanmuSessionTopMessages } from "@/lib/danmu/client";
import { shanghaiDate } from "@/lib/danmu/range";
import { danmuHotContentId } from "@/lib/danmu-hot-content";
import { danmuHotEnabled, getPublishedDanmuHotItems, importDanmuSessionTopMessages } from "@/lib/danmu-hot-server";
import { DANMU_HOT_SORTS, type DanmuHotSort } from "@/lib/danmu-hot-types";
import { attachRatingCookie } from "@/lib/rating-device";
import { interactionDevice as ratingDevice } from "@/lib/interaction-device";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
let lastAutomaticSnapshotAt = 0;

export async function GET(request: NextRequest) {
  const requestedSort = request.nextUrl.searchParams.get("sort") ?? "messages";
  if (!DANMU_HOT_SORTS.includes(requestedSort as DanmuHotSort)) {
    return NextResponse.json({ error: "排序方式无效。" }, { status: 400 });
  }
  if (!danmuHotEnabled()) {
    if (process.env.NODE_ENV === "development") {
      try {
        const ranking = await getDanmuSessionTopMessages();
        const seenDate = shanghaiDate(new Date(ranking.session.startedAt));
        const items = requestedSort === "favorites" ? [] : ranking.items.map((item) => ({
          id: danmuHotContentId(item.content), content: item.content,
          firstSeenDate: seenDate, lastSeenDate: seenDate,
          totalMessageCount: item.messageCount, activeSessionCount: 1,
          likeCount: 0, favoriteCount: 0, likedByViewer: false, favoritedByViewer: false,
        }));
        return NextResponse.json({ enabled: true, interactionsEnabled: false, preview: true, generatedAt: new Date().toISOString(), sort: requestedSort, items, collectionNote: "本地真实数据预览：当前场次 Top 50 尚未经过人工精选，点赞和收藏不会保存。" });
      } catch (error) {
        console.error("[danmu-hot-preview] Listener read failed.", error);
      }
    }
    return NextResponse.json({ enabled: false, interactionsEnabled: false, generatedAt: new Date().toISOString(), sort: "messages", items: [], collectionNote: "", error: "弹幕热榜尚未启用。" }, { status: 503 });
  }
  try {
    if (Date.now() - lastAutomaticSnapshotAt >= 10 * 60_000) {
      try {
        const ranking = await getDanmuSessionTopMessages();
        await importDanmuSessionTopMessages(ranking.session.startedAt, ranking.session.endedAt, ranking.items);
        lastAutomaticSnapshotAt = Date.now();
      } catch (error) {
        if (error instanceof DanmuApiError && error.code === "SESSION_NOT_FOUND") {
          lastAutomaticSnapshotAt = Date.now();
        } else {
          console.error("[danmu-hot] Automatic candidate snapshot failed.", error);
        }
      }
    }
    const device = await ratingDevice(request);
    const sort = requestedSort as DanmuHotSort;
    const items = await getPublishedDanmuHotItems(device.deviceHash, sort);
    const response = NextResponse.json({
      enabled: true,
      interactionsEnabled: true,
      generatedAt: new Date().toISOString(),
      sort,
      items,
      collectionNote: "发送次数综合已记录日榜、分时榜和场次榜，重叠统计不相加；分时采集可能不完整，不代表完整历史总量。",
    });
    response.headers.set("Cache-Control", "private, no-store");
    return attachRatingCookie(response, device);
  } catch (error) {
    console.error("[danmu-hot] Read failed.", error);
    return NextResponse.json({ enabled: false, interactionsEnabled: false, generatedAt: new Date().toISOString(), sort: "messages", items: [], collectionNote: "", error: "弹幕热榜暂时无法读取。" }, { status: 503 });
  }
}
