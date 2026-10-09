import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { VoiceRoom } from "@/components/voice-room";
import { validCode } from "@/lib/voice/types";
import "../../voice/voice.css";
export const metadata:Metadata={title:"进入牛棚语音",robots:{index:false,follow:false}};
export default async function KookVoiceCodePage({params}:{params:Promise<{code:string}>}) {
  const {code}=await params;
  if (!validCode(code)) notFound();
  return <VoiceRoom initialCode={code}/>;
}
