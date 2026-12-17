import { useEffect } from "react";

/**
 * Keeps the full-screen game the size of the part of the page you can actually see (ADR 0008 §1).
 *
 * Chrome on Android resizes the layout when the keyboard opens (`interactive-widget=resizes-content`
 * in index.html), so `100dvh` is enough there. Safari on iOS ignores that and pans the page instead,
 * pushing the chat header off screen. This mirrors `visualViewport.height` into `--app-height`
 * (which `.full` in RoomScreen uses before `100dvh`) and keeps the page scrolled to the top.
 */
export function useVisualViewportHeight(active: boolean): void {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!active || !vv) return;
    const root = document.documentElement;
    const update = () => {
      root.style.setProperty("--app-height", `${Math.round(vv.height)}px`);
      if (window.scrollY !== 0) window.scrollTo(0, 0);
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      root.style.removeProperty("--app-height");
    };
  }, [active]);
}
