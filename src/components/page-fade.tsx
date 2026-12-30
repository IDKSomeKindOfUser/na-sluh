"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef } from "react";
import { FAST_MS, prefersReducedMotion } from "./page-motion";

/** Fades pages only where view transitions do not run: history moves and old browsers. */
export function PageFade() {
  const pathname = usePathname();
  const shown = useRef(pathname);
  const historyPath = useRef<string | null>(null);

  useEffect(() => {
    const onPopState = () => {
      historyPath.current = window.location.pathname;
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useLayoutEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    const historyMove = historyPath.current === pathname;
    historyPath.current = null;
    if (prefersReducedMotion()) return;
    const hasViewTransitions = typeof document.startViewTransition === "function";
    if (hasViewTransitions && !historyMove) return;
    // The header stays solid and the content never starts from nothing: no empty frame.
    const page = document.querySelector(".page main");
    if (page === null) return;
    const animation = page.animate([{ opacity: 0.3 }, { opacity: 1 }], {
      duration: FAST_MS,
      easing: "ease-out",
    });
    return () => animation.cancel();
  }, [pathname]);

  return null;
}
