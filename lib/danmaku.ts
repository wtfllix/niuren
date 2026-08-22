import { z } from "zod";
import rawDanmaku from "@/content/danmaku.json";

const danmakuSchema = z.object({
  title: z.string().max(30),
  status: z.string().min(1).max(30),
  emptyText: z.string().min(1).max(50),
  footerLeft: z.string().max(30),
  footerRight: z.string().min(1).max(30),
  messages: z.array(z.string().min(1).max(80)).max(100),
});

export const danmaku = danmakuSchema.parse(rawDanmaku);
