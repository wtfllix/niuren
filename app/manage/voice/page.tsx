import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getVoiceAdminIdentity } from "@/lib/voice/admin";
import { ManageNav } from "@/components/manage-nav";
import { VoiceManager } from "@/components/voice-manager";
import "./voice-manager.css";
export const dynamic="force-dynamic";
export const metadata:Metadata={title:"牛棚语音管理",robots:{index:false,follow:false}};
export default async function VoiceManagePage() {
  if(!await getVoiceAdminIdentity(await headers()))notFound();
  return <div className="shell manager-page"><header className="manager-heading"><p>VOICE ROOMS</p><h1>牛棚语音</h1><span>管理当前语音、固定号码与特殊预留号码。</span><ManageNav active="voice"/></header><VoiceManager/></div>;
}
