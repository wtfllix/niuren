import { notFound,permanentRedirect } from "next/navigation";
import { voiceCodePath } from "@/lib/voice/paths";
import { validCode } from "@/lib/voice/types";
export default async function VoiceCodePage({params}:{params:Promise<{code:string}>}) {
  const {code}=await params;
  if (!validCode(code)) notFound();
  permanentRedirect(voiceCodePath(code));
}
