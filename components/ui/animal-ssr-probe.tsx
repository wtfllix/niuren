"use client";

import { useState } from "react";
import { AnimalButton } from "@/components/ui/animal-button";
import { AnimalModal } from "@/components/ui/animal-modal";
import { AnimalDrawerClient } from "@/components/ui/animal-drawer-client";

export function AnimalSsrProbe() {
  const [modalOpen, setModalOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <section className="ui-probe">
      <p>此页只用于技术验证，不在全站导航中，也没有替换任何业务弹窗。</p>
      <p role="status">Modal 首屏保持关闭；Drawer 只在点击后客户端加载。</p>
      <div className="ui-probe-actions">
        <AnimalButton type="primary" htmlType="button" onClick={() => setModalOpen(true)}>
          打开 Modal
        </AnimalButton>
        <AnimalButton htmlType="button" onClick={() => setDrawerOpen(true)}>
          打开 Drawer
        </AnimalButton>
      </div>
      <AnimalModal
        open={modalOpen}
        variant="default"
        typewriter={false}
        title="Modal SSR 验证"
        onClose={() => setModalOpen(false)}
        footer={<AnimalButton htmlType="button" onClick={() => setModalOpen(false)}>关闭</AnimalButton>}
      >
        <p>Modal 首屏保持关闭，点击后才挂载；typewriter 已关闭。</p>
      </AnimalModal>
      <AnimalDrawerClient open={drawerOpen} title="Drawer SSR 验证" onClose={() => setDrawerOpen(false)}>
        <p>Drawer 通过 next/dynamic 的 ssr:false 客户端动态加载。</p>
      </AnimalDrawerClient>
    </section>
  );
}
