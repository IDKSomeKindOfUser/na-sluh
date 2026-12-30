"use client";

import { useSearchParams } from "next/navigation";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { useCatalogPending } from "./catalog-pending";
import { prefersReducedMotion } from "./page-motion";

/**
 * Dims the old results while the next ones load. The cards change places by themselves,
 * and the words around them fade in.
 */
export function CatalogResults({ children }: { children: ReactNode }) {
  const pending = useCatalogPending()?.pending ?? false;
  const searchKey = useSearchParams().toString();
  const ref = useRef<HTMLDivElement>(null);
  const shownKey = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (shownKey.current === null) {
      shownKey.current = searchKey;
      return;
    }
    if (shownKey.current === searchKey) return;
    shownKey.current = searchKey;
    if (prefersReducedMotion()) return;
    const words = ref.current?.querySelectorAll(".empty, .pagination") ?? [];
    const animations = [...words].map((element) =>
      element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "ease-out" }),
    );
    return () => {
      for (const animation of animations) animation.cancel();
    };
  }, [searchKey]);

  return (
    <div
      ref={ref}
      className={pending ? "catalog-results is-pending" : "catalog-results"}
      aria-busy={pending}
    >
      {children}
    </div>
  );
}
