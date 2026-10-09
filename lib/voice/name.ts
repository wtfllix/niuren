import { VoiceError } from "./types.ts";
export function voiceRoomName(input:string) {
  const clean=input.normalize("NFKC").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,"").trim().replace(/^🐮\s*/,"");
  if (!clean.trim()) throw new VoiceError("牛棚名称不能为空。");
  return "🐮 "+Array.from(clean).slice(0,40).join("");
}
