import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createCinemaSubmission, findDuplicateCinemaClip, CinemaError } from "@/lib/cinema/repository";
import { CinemaVideoLinkError, resolveCinemaVideoInput } from "@/lib/cinema/video-link";
import { interactionDevice } from "@/lib/interaction-device";
import { allowRatingWrite, ratingRequestIp, validRatingOrigin } from "@/lib/rating-security";
import { attachRatingCookie } from "@/lib/rating-device";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const submissionSchema = z.object({
  gameName: z.string().trim().min(1, "请填写游戏名称。").max(80, "游戏名称不能超过 80 字。"),
  videoLink: z.string().trim().min(1, "请填写 B 站视频链接或 BV 号。").max(1000),
}).strict();

export async function POST(request: NextRequest) {
  if (!validRatingOrigin(request)) {
    return NextResponse.json({ error: "请求来源无效。" }, { status: 403 });
  }
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return NextResponse.json({ error: "请求格式无效。" }, { status: 415 });
  }
  if (Number(request.headers.get("content-length") ?? 0) > 4_096) {
    return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
  }

  try {
    const device = await interactionDevice(request);
    const ip = ratingRequestIp(request);
    if (
      !allowRatingWrite(`cinema-submission-ip:${ip}`, 6, 60 * 60 * 1_000)
      || !allowRatingWrite(`cinema-submission-device:${device.deviceHash}`, 6, 60 * 60 * 1_000)
    ) {
      return NextResponse.json({ error: "投稿太频繁，请稍后再试。" }, { status: 429 });
    }

    const rawBody = await request.text();
    if (Buffer.byteLength(rawBody) > 4_096) {
      return NextResponse.json({ error: "请求内容过大。" }, { status: 413 });
    }
    const body = submissionSchema.parse(JSON.parse(rawBody));
    const video = await resolveCinemaVideoInput(body.videoLink);
    const duplicate = await findDuplicateCinemaClip(video.platform, video.externalId, video.part);
    if (duplicate) {
      return NextResponse.json(
        { error: `这个视频已经在放映厅收录：${duplicate.gameName} · ${duplicate.title}。` },
        { status: 409 },
      );
    }

    const submission = await createCinemaSubmission({
      gameName: body.gameName,
      sourceUrl: video.sourceUrl,
      submitterHash: device.deviceHash,
    });
    const response = NextResponse.json({
      ok: true,
      pending: true,
      message: "投稿已提交，管理员核对并收录后会出现在放映厅。",
      submission: {
        id: submission.id,
        gameName: submission.gameName,
        sourceUrl: submission.sourceUrl,
        status: submission.status,
      },
    }, { status: 201 });
    response.headers.set("Cache-Control", "private, no-store");
    return attachRatingCookie(response, device);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues[0]?.message ?? "投稿内容无效。" }, { status: 400 });
    }
    if (error instanceof SyntaxError) {
      return NextResponse.json({ error: "请求内容不是有效 JSON。" }, { status: 400 });
    }
    if (error instanceof CinemaVideoLinkError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof CinemaError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "投稿暂时无法提交，请稍后再试。" }, { status: 503 });
  }
}
