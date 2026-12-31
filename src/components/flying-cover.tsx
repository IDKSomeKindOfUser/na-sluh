"use client";

import { type ReactNode, useSyncExternalStore, ViewTransition } from "react";

let flyingSlug: string | null = null;
const listeners = new Set<() => void>();

/** Names the record whose cover flies during the next page transition; null for none. */
export function setFlyingCover(slug: string | null): void {
  if (flyingSlug === slug) return;
  flyingSlug = slug;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The cover of the opened record flies to its place on the new page. Every other cover stays
 * inside its page: a pair further down the new page would leave it hanging over the circle.
 */
export function FlyingCover({ slug, children }: { slug: string; children: ReactNode }) {
  const flies = useSyncExternalStore(
    subscribe,
    () => flyingSlug === slug,
    () => false,
  );
  return (
    // The key: React forgets a name only when its boundary goes, not when the name changes.
    <ViewTransition
      key={slug}
      name={`cover-${slug}`}
      share={flies ? "cover" : "none"}
      default="none"
    >
      {children}
    </ViewTransition>
  );
}
