import type { NiurenNote } from "@/lib/niuren-note-types";

export const initialNiurenNotes: NiurenNote[] = [
  {
    id: "initial-10",
    nickname: "直播间后排",
    content: "牛人，今天直播也辛苦啦，记得早点休息！",
    createdAt: "2026-08-23T12:10:00.000Z",
  },
  {
    id: "initial-9",
    nickname: "蹲在直播间门口",
    content: "希望以后还能看到更多有意思的节目企划，继续整活！",
    createdAt: "2026-08-23T03:36:00.000Z",
  },
  {
    id: "initial-8",
    nickname: "老小牛崽",
    content: "第一次看你直播是在去年夏天，不知不觉已经追了这么久。",
    createdAt: "2026-08-22T02:52:00.000Z",
  },
  {
    id: "initial-7",
    nickname: "玻璃波波",
    content: "牛人出事了！\n（好事）",
    createdAt: "2026-08-21T01:18:00.000Z",
  },
  {
    id: "initial-6",
    nickname: "早点睡觉协会",
    content: "节目效果很重要，身体也一样重要。少熬一点夜，多吃一点饭，小牛崽们还等着看你播很久很久。",
    createdAt: "2026-08-20T08:45:00.000Z",
  },
  {
    id: "initial-5",
    nickname: "点歌未遂",
    content: "昂玻璃波波！下次什么时候再唱歌？",
    createdAt: "2026-08-19T06:22:00.000Z",
  },
  {
    id: "initial-4",
    nickname: "今天也在看",
    content: "感谢你带来的快乐，心情不好的时候看看直播，总能笑出来。",
    createdAt: "2026-08-18T08:06:00.000Z",
  },
  {
    id: "initial-3",
    nickname: "路过的策划",
    content: "建议偶尔做一期小牛崽投稿回顾，感觉会很有节目效果。",
    createdAt: "2026-08-17T05:50:00.000Z",
  },
  {
    id: "initial-2",
    nickname: "小牛崽007",
    content: "祝直播间越来越热闹，也祝牛人每天都有好心情 🐮",
    createdAt: "2026-08-16T09:28:00.000Z",
  },
  {
    id: "initial-1",
    nickname: "慢慢来就好",
    content: "慢慢来，一直做自己喜欢的事就好。\n我们都在。",
    createdAt: "2026-08-15T07:12:00.000Z",
  },
].map((note) => ({
  ...note,
  pinnedAt: null,
  likeCount: 0,
  likedByViewer: false,
}));
