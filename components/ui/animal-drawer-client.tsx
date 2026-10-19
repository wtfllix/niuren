"use client";

import dynamic from "next/dynamic";
import type { DrawerProps } from "animal-island-ui";

const Drawer = dynamic(() => import("animal-island-ui").then((module) => module.Drawer), {
  ssr: false,
  loading: () => <p role="status">Drawer 正在加载…</p>,
});

export function AnimalDrawerClient(props: DrawerProps) {
  if (!props.open) return null;
  return <Drawer {...props} />;
}
