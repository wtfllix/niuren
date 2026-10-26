"use client";

import { useState } from "react";
import { AccountLoginDialog } from "@/components/account-controls";

export function CommunityLogin() {
  const [open, setOpen] = useState(true);
  return <div className="shell">
    <h1>牛棚社区</h1>
    <p>使用主站账号登录，进入社区分享日常。</p>
    <button type="button" className="nav-bubble" onClick={() => setOpen(true)}>登录并进入社区</button>
    {open && <AccountLoginDialog returnTo="/community" onClose={() => setOpen(false)} />}
  </div>;
}
