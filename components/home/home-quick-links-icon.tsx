import {
  BarChart3,
  Crosshair,
  Flame,
  Gamepad2,
  MapPin,
  MessageSquareHeart,
  MessagesSquare,
  Sparkles,
  Trophy,
  Tv,
  Wind,
} from "lucide-react";
import type { HomeQuickLinkIconName } from "@/lib/home-quick-links";

type HomeQuickLinkIconProps = {
  icon: HomeQuickLinkIconName;
  size?: number;
};

export function HomeQuickLinkIcon({ icon, size = 18 }: HomeQuickLinkIconProps) {
  switch (icon) {
    case "message-square-heart":
      return <MessageSquareHeart size={size} aria-hidden="true" />;
    case "map-pin":
      return <MapPin size={size} aria-hidden="true" />;
    case "trophy":
      return <Trophy size={size} aria-hidden="true" />;
    case "messages-square":
      return <MessagesSquare size={size} aria-hidden="true" />;
    case "flame":
      return <Flame size={size} aria-hidden="true" />;
    case "sparkles":
      return <Sparkles size={size} aria-hidden="true" />;
    case "tv":
      return <Tv size={size} aria-hidden="true" />;
    case "gamepad-2":
      return <Gamepad2 size={size} aria-hidden="true" />;
    case "wind":
      return <Wind size={size} aria-hidden="true" />;
    case "crosshair":
      return <Crosshair size={size} aria-hidden="true" />;
    case "bar-chart-3":
      return <BarChart3 size={size} aria-hidden="true" />;
  }
}
