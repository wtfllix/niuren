export const NIUREN_NOTE_MAX_LENGTH = 300;
export const NIUREN_NOTE_NICKNAME_MAX_LENGTH = 16;

export type NiurenNote = {
  id: string;
  nickname: string;
  content: string;
  createdAt: string;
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
