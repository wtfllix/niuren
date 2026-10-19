"use client";

import { Button as AnimalIslandButton } from "animal-island-ui";
import type { ComponentProps } from "react";

export type AnimalButtonProps = ComponentProps<typeof AnimalIslandButton>;

/**
 * Thin adapter around animal-island-ui Button.
 * Keeps native submit type explicit and prevents repeat activation while loading.
 */
export function AnimalButton({ loading = false, disabled, onClick, ...props }: AnimalButtonProps) {
  return (
    <AnimalIslandButton
      {...props}
      loading={loading}
      disabled={disabled || loading}
      onClick={loading ? undefined : onClick}
      aria-busy={loading || undefined}
    />
  );
}
