import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CinemaGameDetail } from "@/components/cinema/cinema-game-detail";
import { databaseConfigured } from "@/lib/database";
import {
  getPublicCinemaGameBySlug,
  listPublicCinemaClips,
  listPublicCinemaGames,
} from "@/lib/cinema/repository";
import { CINEMA_GAME_PAGE_SIZE, type CinemaClipSort } from "@/lib/cinema/types";
import "../../cinema.css";

export const dynamic = "force-dynamic";

const VALID_CLIP_SORTS = new Set<CinemaClipSort>(["latest", "oldest", "live_date", "source_published"]);

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  if (!databaseConfigured()) {
    return { title: "牛棚放映厅" };
  }
  const { slug } = await params;
  try {
    const game = await getPublicCinemaGameBySlug(slug);
    if (!game) {
      return { title: "未找到游戏 · 牛棚放映厅", robots: { index: false, follow: false } };
    }
    const description = game.description
      ? `${game.name}直播切片收藏：${game.description}`
      : `浏览牛棚放映厅中「${game.name}」的全部 ${game.publishedClipCount} 条游戏直播切片。`;
    return {
      title: `${game.name} · 牛棚放映厅`,
      description,
      alternates: { canonical: `/cinema/game/${game.slug}` },
      openGraph: {
        title: `${game.name} · 牛棚放映厅`,
        description,
        url: `/cinema/game/${game.slug}`,
      },
    };
  } catch {
    return { title: "牛棚放映厅" };
  }
}

export default async function CinemaGamePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!databaseConfigured()) notFound();

  const { slug } = await params;
  const sp = await searchParams;
  const query = firstParam(sp.q).trim().slice(0, 100);
  const rawSort = firstParam(sp.sort);
  const sort: CinemaClipSort = VALID_CLIP_SORTS.has(rawSort as CinemaClipSort)
    ? (rawSort as CinemaClipSort)
    : "latest";
  const rawPage = Number(firstParam(sp.page) || 1);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

  const game = await getPublicCinemaGameBySlug(slug);
  if (!game) notFound();

  const [allGames, clips] = await Promise.all([
    listPublicCinemaGames({ sort: "default" }),
    listPublicCinemaClips({
      gameId: game.id,
      query: query || undefined,
      sort,
      page,
      pageSize: CINEMA_GAME_PAGE_SIZE,
    }),
  ]);

  return (
    <CinemaGameDetail
      game={game}
      allGames={allGames}
      clips={clips}
      query={query}
      sort={sort}
    />
  );
}
