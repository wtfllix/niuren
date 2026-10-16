"use client";

import { useState } from "react";
import { Copy, Download, Monitor } from "lucide-react";
import { AccountDialog } from "@/components/account-controls";

const launchCommand = 'chrome.exe --app="https://niu123.net/companion" --window-size=360,900';

export function CompanionDesktopLauncher() {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(launchCommand);
      setCopied(true); setCopyFailed(false);
    } catch { setCopyFailed(true); }
  }
  return <>
    <button type="button" className="companion-desktop-entry" onClick={() => { setCopied(false); setCopyFailed(false); setOpen(true); }}>
      <Monitor size={12} aria-hidden="true" />独立小窗
    </button>
    {open && <AccountDialog title="用独立小窗陪伴" onClose={() => setOpen(false)}>
      <div className="companion-desktop-guide">
        <p>推荐在 Windows 上使用 Chrome 独立窗口。隐藏地址栏，放在屏幕一侧，窗口大小随手调整。</p>
        <a className="companion-desktop-download" href="/companion/niu123-companion-windows.zip" download>
          <Download size={16} aria-hidden="true" />下载 Windows 快捷方式
        </a>
        <ol>
          <li>下载后右键 ZIP，选择“全部解压缩”。</li>
          <li>把“直播伴侣”快捷方式放到桌面。</li>
          <li>双击打开，以后从桌面直接进入。</li>
        </ol>
        <p className="companion-desktop-note">需要先安装 Google Chrome。初始窗口为 360 × 900，可拖动边缘继续缩放。</p>
        <details>
          <summary>也可以复制命令打开</summary>
          <p>按 Win + R，粘贴以下命令并回车。</p>
          <code>{launchCommand}</code>
          <button type="button" className="companion-desktop-copy" onClick={() => void copyCommand()}>
            <Copy size={13} aria-hidden="true" />{copied ? "已复制" : "复制打开命令"}
          </button>
          {copyFailed && <p role="status">请选中上方命令，手动复制。</p>}
        </details>
      </div>
    </AccountDialog>}
  </>;
}
