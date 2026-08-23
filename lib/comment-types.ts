export const COMMENT_MAX_LENGTH = 50;

export type CommentStatus = "pending" | "approved" | "rejected";

export type PersonComment = {
  id: string;
  content: string;
  createdAt: string;
};

export type PublicCommentsResponse = {
  enabled: boolean;
  comments: PersonComment[];
  count: number;
  error?: string;
};

export type CommentFeedItem = PersonComment & {
  personId: string;
  personName: string;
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
