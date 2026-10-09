import { inviteCode } from "./permissions";

export type VoiceHandoff = { inviteUrl:string; clientUrl:string };

// Matches KOOK's official invite landing page: openApp({path:"/invite",query:{code}}).
// This is an invite handoff, not a fabricated voice-channel deep link.
export function voiceHandoff(inviteUrl:string):VoiceHandoff {
  const code=inviteCode(inviteUrl);
  return {inviteUrl,clientUrl:"kook:///invite?"+new URLSearchParams({code}).toString()};
}
