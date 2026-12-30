"use client";

import { useSearchParams } from "next/navigation";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { useCatalogPending } from "./catalog-pending";
import { prefersReducedMotion } from "./page-motion";

/** Dims the old results while the next ones load and fades the new ones in. */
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
    const element = ref.current;
    if (element === null) return;
    const animation = element.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 200,
      easing: "ease-out",
    });
    return () => animation.cancel();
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
