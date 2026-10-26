/** Shared shapes for the in-game leaderboard; safe to import from client components. */
export type MergeCalfLeaderboardEntry = {
  rank: number;
  name: string;
  avatarUrl: string | null;
  score: number;
  highestLevel: number;
  updatedAt: string;
  viewer: boolean;
};

export type MergeCalfViewer = {
  rank: number;
  score: number;
  highestLevel: number;
  plays: number;
  updatedAt: string;
};

export type MergeCalfLeaderboardResponse = {
  enabled: boolean;
  signedIn: boolean;
  accountId: string | null;
  entries: MergeCalfLeaderboardEntry[];
  viewer: MergeCalfViewer | null;
  total: number;
  error?: string;
};

export type MergeCalfSubmitResponse = {
  enabled?: boolean;
  saved?: boolean;
  improved?: boolean;
  rank?: number;
  total?: number;
  bestScore?: number;
  bestLevel?: number;
  plays?: number;
  error?: string;
  field?: string;
  status?: number;
  retryAfterMs?: number;
};
