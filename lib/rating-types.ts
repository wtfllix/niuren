export type StarDistribution = [number, number, number, number, number];

export type RatingSummary = {
  personId: string;
  average: number;
  count: number;
  distribution: StarDistribution;
  viewerScore: number | null;
};

export type RatingStatsResponse = {
  enabled: boolean;
  ratings: RatingSummary[];
};

export function emptyRatingSummary(personId: string): RatingSummary {
  return {
    personId,
    average: 0,
    count: 0,
    distribution: [0, 0, 0, 0, 0],
    viewerScore: null,
  };
}
