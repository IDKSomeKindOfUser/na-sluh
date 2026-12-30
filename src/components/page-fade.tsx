"use client";

import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef } from "react";
import { FAST_MS, prefersReducedMotion } from "./page-motion";

/** Fades the new page in on client-side navigation only; the first paint stays untouched. */
export function PageFade() {
  const pathname = usePathname();
  const shown = useRef(pathname);

  useLayoutEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    if (prefersReducedMotion()) return;
    const page = document.querySelector(".page");
    if (page === null) return;
    const animation = page.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: FAST_MS,
      easing: "ease-out",
    });
    return () => animation.cancel();
  }, [pathname]);

  return null;
}
