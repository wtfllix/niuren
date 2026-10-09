import type { Metadata } from "next";
import { VoiceRoom } from "@/components/voice-room";
import "../voice/voice.css";
export const metadata:Metadata={title:"牛棚语音",description:"去三千牛棚牛棚语音，输入朋友的牛棚号，一起聊天、开黑。",robots:{index:false,follow:false}};
export default async function KookVoicePage({searchParams}:{searchParams:Promise<{error?:string}>}) {
  const {error}=await searchParams;
  const errors:Record<string,string>={"not-found":"未找到有效牛棚，请检查房间号。","rate-limit":"尝试过于频繁，请稍后再试。",unavailable:"牛棚语音暂时不可用，请稍后再试。"};
  return <VoiceRoom initialError={errors[error ?? ""] ?? ""}/>;
}
