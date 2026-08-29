export type Source = {
  label: string;
  url?: string;
};

export type SocialLink = {
  platform: string;
  handle: string;
  url?: string;
};

export type Video = {
  id: string;
  bvid: string;
  title: string;
  date: string;
  description?: string;
  bilibiliUrl: string;
  sourceLabel?: string;
  coverImage?: string;
};

export type Person = {
  id: string;
  slug: string;
  name: string;
  aliases: string[];
  summary: string;
  firstSeen: string;
  tags: string[];
  timelinePhoto: string;
  coverImage?: string;
  socialLinks: SocialLink[];
  sources: Source[];
  videoIds: string[];
};

export type ResolvedPerson = Person & { videos: Video[] };

export type PersonSummary = Pick<
  Person,
  "id" | "slug" | "name" | "aliases" | "summary" | "firstSeen" | "tags" | "timelinePhoto" | "coverImage"
>;

export type TimelineEvent = {
  id: string;
  title: string;
  date: string;
  endDate?: string;
  location?: string;
  participants: string[];
  summary: string;
  tags: string[];
  timelinePhoto: string;
  videoIds: string[];
  sources: Source[];
};
