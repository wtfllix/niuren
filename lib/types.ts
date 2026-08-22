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
  title: string;
  date: string;
  description: string;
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
  isDemo: boolean;
  socialLinks: SocialLink[];
  sources: Source[];
  videos: Video[];
};

export type PersonSummary = Pick<
  Person,
  "id" | "slug" | "name" | "aliases" | "summary" | "firstSeen" | "tags" | "timelinePhoto" | "coverImage" | "isDemo"
>;
