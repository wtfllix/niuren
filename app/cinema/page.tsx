import type { Metadata } from "next";
import { CinemaHome } from "@/components/cinema/cinema-home";
import { databaseConfigured } from "@/lib/database";
import {
  listPublicCinemaClips,
  listPublicCinemaGames,
  listPublicRecentClips,
} from "@/lib/cinema/repository";
import {
  CINEMA_GAME_PAGE_SIZE,
  CINEMA_HOME_RECENT_LIMIT,
  type CinemaClipSort,
  type CinemaGameSort,
} from "@/lib/cinema/types";
import "./cinema.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "牛棚放映厅 · Niu Cinema",
  description: "按游戏分类整理牛人的游戏直播切片收藏馆，轻松浏览、搜索并前往原视频平台观看。",
  alternates: { canonical: "/cinema" },
  openGraph: {
    title: "牛棚放映厅 · Niu Cinema",
    description: "按游戏分类整理牛人的游戏直播切片收藏馆。",
    url: "/cinema",
  },
};

const VALID_GAME_SORTS = new Set<CinemaGameSort>(["default", "latest", "count"]);
const VALID_CLIP_SORTS = new Set<CinemaClipSort>(["latest", "oldest", "live_date", "source_published"]);

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function CinemaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const query = firstParam(params.q).trim().slice(0, 100);
  const viewAllClips = firstParam(params.view) === "clips";
  const rawGameSort = firstParam(params.gameSort);
  const gameSort: CinemaGameSort = VALID_GAME_SORTS.has(rawGameSort as CinemaGameSort)
    ? (rawGameSort as CinemaGameSort)
    : "default";
  const rawClipSort = firstParam(params.sort);
  const clipSort: CinemaClipSort = VALID_CLIP_SORTS.has(rawClipSort as CinemaClipSort)
    ? (rawClipSort as CinemaClipSort)
    : "latest";
  const rawPage = Number(firstParam(params.page) || 1);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

  let games: Awaited<ReturnType<typeof listPublicCinemaGames>> = [];
  let recentClips: Awaited<ReturnType<typeof listPublicRecentClips>> = [];
  let pagedClips: Awaited<ReturnType<typeof listPublicCinemaClips>> | null = null;
  let dbUnavailable = !databaseConfigured();

  if (!dbUnavailable) {
    try {
      if (query) {
        [games, pagedClips] = await Promise.all([
          listPublicCinemaGames({ sort: gameSort, query }),
          listPublicCinemaClips({ query, sort: clipSort, page, pageSize: CINEMA_GAME_PAGE_SIZE }),
        ]);
      } else if (viewAllClips) {
        pagedClips = await listPublicCinemaClips({
          sort: clipSort,
          page,
          pageSize: CINEMA_GAME_PAGE_SIZE,
        });
      } else {
        [games, recentClips] = await Promise.all([
          listPublicCinemaGames({ sort: gameSort }),
          listPublicRecentClips(CINEMA_HOME_RECENT_LIMIT),
        ]);
      }
    } catch {
      dbUnavailable = true;
    }
  }

  return (
    <CinemaHome
      query={query}
      viewAllClips={viewAllClips && !query}
      gameSort={gameSort}
      clipSort={clipSort}
      games={games}
      recentClips={recentClips}
      pagedClips={pagedClips}
      dbUnavailable={dbUnavailable}
    />
  );
}
