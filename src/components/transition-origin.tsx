"use client";

import { useEffect } from "react";
import { stripLang } from "@/i18n/lang";
import { setFlyingCover } from "./flying-cover";

interface ActiveViewTransition {
  skipTransition(): void;
}

type TransitionDocument = Document & {
  activeViewTransition?: ActiveViewTransition | null;
};

function sameOriginLink(target: EventTarget | null): HTMLAnchorElement | null {
  if (!(target instanceof Element)) return null;
  const anchor = target.closest("a[href]");
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  const href = anchor.getAttribute("href");
  if (href === null) return null;
  const url = new URL(anchor.href, window.location.href);
  return url.origin === window.location.origin ? anchor : null;
}

function coverOf(anchor: HTMLAnchorElement): Element | null {
  const card = anchor.matches(".block, .art") ? anchor : anchor.closest(".block, .art");
  if (!(card instanceof HTMLElement)) return null;
  return card.querySelector(card.classList.contains("block") ? ".thumb" : ".sleeve");
}

/** Remembers where a same-origin click started; drives the circle and cover transition. */
export function TransitionOrigin() {
  useEffect(() => {
    const root = document.documentElement;
    let skippedPoint: { x: number; y: number } | null = null;
    let replayedPoint: { x: number; y: number } | null = null;

    const onPointerDown = (event: PointerEvent) => {
      skippedPoint = null;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (!("activeViewTransition" in document)) return;
      const transition = (document as TransitionDocument).activeViewTransition;
      if (transition === null || transition === undefined) return;
      transition.skipTransition();
      skippedPoint = { x: event.clientX, y: event.clientY };
    };

    const onClick = (event: MouseEvent) => {
      const skipped = skippedPoint;
      skippedPoint = null;

      if (
        skipped !== null &&
        !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) &&
        (event.target === document.documentElement || event.target === document.body)
      ) {
        const hit = document.elementFromPoint(skipped.x, skipped.y);
        const control = hit?.closest("a, button");
        if (
          control instanceof HTMLElement &&
          !(control instanceof HTMLButtonElement && control.disabled)
        ) {
          replayedPoint = skipped;
          try {
            control.click();
          } finally {
            replayedPoint = null;
          }
        }
        return;
      }

      const anchor = sameOriginLink(event.target);
      if (anchor === null) return;
      const { path } = stripLang(anchor.pathname);
      setFlyingCover(/^\/item\/([^/]+)$/.exec(path)?.[1] ?? null);

      let x = event.clientX;
      let y = event.clientY;
      const cover = coverOf(anchor);
      if (cover !== null) {
        const box = cover.getBoundingClientRect();
        x = box.left + box.width / 2;
        y = box.top + box.height / 2;
      } else if (replayedPoint !== null) {
        x = replayedPoint.x;
        y = replayedPoint.y;
      } else if (x === 0 && y === 0) {
        const box = anchor.getBoundingClientRect();
        x = box.left + box.width / 2;
        y = box.top + box.height / 2;
      }

      const radius =
        Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)) + 2;
      root.style.setProperty("--wash-x", `${x}px`);
      root.style.setProperty("--wash-y", `${y}px`);
      root.style.setProperty("--wash-r", `${radius}px`);
    };

    const onPointerCancel = () => {
      skippedPoint = null;
    };

    document.addEventListener("pointerdown", onPointerDown, { capture: true, passive: true });
    document.addEventListener("click", onClick, { capture: true, passive: true });
    document.addEventListener("pointercancel", onPointerCancel, { capture: true, passive: true });
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, { capture: true });
      document.removeEventListener("click", onClick, { capture: true });
      document.removeEventListener("pointercancel", onPointerCancel, { capture: true });
    };
  }, []);

  return null;
}
