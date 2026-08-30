import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import rawRankingCatalog from "@/content/ranking-items.json";

const idSchema = z.string().min(1).max(80).regex(
  /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/,
  "ID 只能使用小写英文、数字、短横线或下划线",
);

const rankingImageSchema = z.string().regex(
  /^\/images\/ranking\/[a-z0-9_-]+\/[a-z0-9_.-]+\.(?:jpe?g|png|webp|avif)$/i,
  "夯拉榜图片必须是 public/images/ranking/<目录>/<图片文件>",
);

export const rankingItemSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(40),
  image: rankingImageSchema.optional(),
});

export const rankingBoardSchema = z.object({
  id: idSchema,
  title: z.string().trim().min(1).max(50),
  description: z.string().trim().max(160).default(""),
  items: z.array(rankingItemSchema).max(200),
}).superRefine((board, context) => {
  const ids = new Set<string>();
  board.items.forEach((item, index) => {
    if (ids.has(item.id)) {
      context.addIssue({ code: "custom", message: `候选项 ID 重复：${item.id}`, path: ["items", index, "id"] });
    }
    ids.add(item.id);
  });
});

const rankingCatalogSchema = z.object({
  boards: z.array(rankingBoardSchema).min(1, "至少保留一个榜单").max(20),
}).superRefine((catalog, context) => {
  const ids = new Set<string>();
  catalog.boards.forEach((board, index) => {
    if (ids.has(board.id)) {
      context.addIssue({ code: "custom", message: `榜单 ID 重复：${board.id}`, path: ["boards", index, "id"] });
    }
    ids.add(board.id);
  });
});

export type RankingItem = z.infer<typeof rankingItemSchema>;
export type RankingBoardDefinition = z.infer<typeof rankingBoardSchema>;
export type RankingCatalog = z.infer<typeof rankingCatalogSchema>;

function verifyImages(catalog: RankingCatalog) {
  if (process.env.NODE_ENV === "test") return;
  for (const board of catalog.boards) {
    for (const item of board.items) {
      if (!item.image) continue;
      const absolutePath = path.join(process.cwd(), "public", item.image.slice(1));
      if (!fs.existsSync(absolutePath)) {
        throw new Error(`榜单“${board.title}”的候选项“${item.name}”缺少图片：${item.image}`);
      }
    }
  }
}

export function parseRankingCatalog(value: unknown) {
  const parsed = rankingCatalogSchema.parse(value);
  verifyImages(parsed);
  return parsed;
}

export const rankingCatalog = parseRankingCatalog(rawRankingCatalog);
