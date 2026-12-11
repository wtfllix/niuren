"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export function useLocalEditor(initialVersion: string) {
  const [version, setVersion] = useState(initialVersion);
  const [dirty, setDirty] = useState(false);
  const revisionRef = useRef(0);
  const dirtyRef = useRef(false);

  const markChanged = useCallback(() => {
    revisionRef.current += 1;
    dirtyRef.current = true;
    setDirty(true);
  }, []);

  const beginSave = useCallback(() => revisionRef.current, []);

  const completeSave = useCallback((savedRevision: number, savedVersion: string) => {
    setVersion(savedVersion);
    const stillClean = revisionRef.current === savedRevision;
    if (stillClean) {
      dirtyRef.current = false;
      setDirty(false);
    }
    return stillClean;
  }, []);

  const markClean = useCallback(() => {
    dirtyRef.current = false;
    setDirty(false);
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const guardNavigation = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!target || target.target === "_blank" || target.hasAttribute("download")) return;
      const url = new URL(target.href, window.location.href);
      if (url.origin !== window.location.origin || `${url.pathname}${url.search}` === `${window.location.pathname}${window.location.search}`) return;
      if (!window.confirm("当前模块还有尚未保存的修改，确定离开吗？")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", guardNavigation, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", guardNavigation, true);
    };
  }, [dirty]);

  return {
    version,
    dirty,
    markChanged,
    beginSave,
    completeSave,
    markClean,
  };
}
