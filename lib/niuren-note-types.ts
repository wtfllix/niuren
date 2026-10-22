export const NIUREN_NOTE_MAX_LENGTH = 300;
export const NIUREN_NOTE_NICKNAME_MAX_LENGTH = 16;
export const NIUREN_NOTE_SORTS = ["recent", "oldest", "liked"] as const;
export const NIUREN_NOTES_PER_PAGE = 6;

export type NiurenNoteSort = typeof NIUREN_NOTE_SORTS[number];

export type NiurenNote = {
  id: string;
  nickname: string;
  content: string;
  createdAt: string;
  pinnedAt: string | null;
  likeCount: number;
  likedByViewer: boolean;
};

export type NiurenNotesResponse = {
  enabled: boolean;
  notes: NiurenNote[];
  count: number;
  nextCursor: string | null;
  hasMore: boolean;
  error?: string;
};

export type AdminNiurenNote = NiurenNote & {
  status: "pending" | "approved" | "rejected";
  reviewedAt: string | null;
};
