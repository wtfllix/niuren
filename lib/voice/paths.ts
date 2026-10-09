export const VOICE_PATH = "/kook";
export function voiceCodePath(code:string) {return VOICE_PATH+"/"+encodeURIComponent(code);}
export function voiceJoinPath(code:string) {return VOICE_PATH+"/join/"+encodeURIComponent(code);}
export function voiceHomePath(error?:string) {
  return VOICE_PATH+(error?"?"+new URLSearchParams({error}).toString():"");
}
