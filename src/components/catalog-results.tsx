"use client";

import { useSearchParams } from "next/navigation";
import { type MouseEvent, type ReactNode, useLayoutEffect, useRef } from "react";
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
  const focusAfterPage = useRef(false);

  useLayoutEffect(() => {
    if (shownKey.current === null) {
      shownKey.current = searchKey;
      return;
    }
    if (shownKey.current === searchKey) return;
    shownKey.current = searchKey;
    if (focusAfterPage.current) {
      focusAfterPage.current = false;
      const main = document.querySelector<HTMLElement>("main");
      main?.focus({ preventScroll: true });
    }
    if (prefersReducedMotion()) return;
    const words = ref.current?.querySelectorAll(".empty, .pagination") ?? [];
    const animations = [...words].map((element) =>
      element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "ease-out" }),
    );
    return () => {
      for (const animation of animations) animation.cancel();
    };
  }, [searchKey]);

  const markPageClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const target = event.target;
    if (target instanceof Element && target.closest(".pagination a") !== null) {
      focusAfterPage.current = true;
    }
  };

  return (
    <div
      ref={ref}
      className={pending ? "catalog-results is-pending" : "catalog-results"}
      aria-busy={pending}
      onClickCapture={markPageClick}
    >
      {children}
    </div>
  );
}
