import { permanentRedirect } from "next/navigation";
import { voiceHomePath } from "@/lib/voice/paths";
export default async function VoicePage({searchParams}:{searchParams:Promise<{error?:string}>}) {
  const {error}=await searchParams;
  permanentRedirect(voiceHomePath(error));
}
