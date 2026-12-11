import Image from "next/image";
import { Award, CakeSlice, Clapperboard, Gamepad2, HeartHandshake, Home, MapPin, MessageCircle, Sparkles, Star, TicketCheck, Trophy, type LucideIcon } from "lucide-react";
import type { HonorDefinition } from "@/lib/account-honors";

const honorIcons: Record<string, LucideIcon> = {
  chat: MessageCircle,
  predict: Gamepad2,
  watch: Clapperboard,
  star: Star,
  oracle: Trophy,
  companion: HeartHandshake,
  first_resident: Home,
  left_a_mark: MapPin,
  shanghai_pickem_bronze: Award,
  shanghai_pickem_silver: Award,
  shanghai_pickem_gold: Award,
  shanghai_pickem_diamond: Award,
  anniversary: CakeSlice,
  event: TicketCheck,
  regular: MapPin,
  special: Sparkles,
  "shanghai-champion": Award,
};

export function AccountHonorIcon({ honor, sizes = "72px" }: { honor: Pick<HonorDefinition, "id" | "imageUrl">; sizes?: string }) {
  if (honor.imageUrl) return <Image className="account-honor-image" src={honor.imageUrl} alt="" width={256} height={256} sizes={sizes} />;
  const Icon = honorIcons[honor.id];
  return Icon ? <Icon aria-hidden="true" /> : null;
}
