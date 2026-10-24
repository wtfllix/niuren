export const COMMENT_MAX_LENGTH = 50;

export type CommentStatus = "pending" | "approved" | "rejected";
export type CommentTimeOrder = "asc" | "desc";
export type ModerationSource = "person" | "event" | "note";
export const MODERATION_BATCH_MAX_ITEMS = 400;

export type ModerationReviewItem = {
  id: string;
  source: ModerationSource;
};

export type AdminModerationItem = {
  id: string;
  source: ModerationSource;
  title: string;
  subtitle: string;
  content: string;
  status: CommentStatus;
  createdAt: string;
  reviewedAt: string | null;
  pinnedAt: string | null;
};

export type PersonComment = {
  id: string;
  content: string;
  createdAt: string;
};

export type PublicCommentsResponse = {
  enabled: boolean;
  comments: PersonComment[];
  count: number;
  nextCursor: string | null;
  hasMore: boolean;
  error?: string;
};

export type CommentFeedItem = PersonComment & {
  personId: string;
  personName: string;
  personSlug: string;
};

export type PublicCommentFeedResponse = {
  enabled: boolean;
  comments: CommentFeedItem[];
  error?: string;
};

export type AdminComment = PersonComment & {
  personId: string;
  personName: string;
  status: CommentStatus;
  reviewedAt: string | null;
};

export type AdminEventComment = PersonComment & {
  eventId: string;
  status: CommentStatus;
  reviewedAt: string | null;
};
