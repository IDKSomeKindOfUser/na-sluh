"use client";

import {
  createElement,
  type ElementType,
  type HTMLAttributes,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { reducedMotion } from "@/motion/engine";
import { keepScreenStill } from "@/motion/still";

/** Closing is as soft as opening: one height curve for every list that changes length. */
export const FOLD_MS = 440;
export const FOLD_EASING = "cubic-bezier(.4,0,.15,1)";
export const FOLD_FADE_MS = 300;
export const FOLD_OPACITY_DELAY_MS = 90;
export const FOLD_SHIFT_PX = 14;

interface FoldProps extends Omit<HTMLAttributes<HTMLElement>, "children" | "className"> {
  open: boolean;
  as?: ElementType;
  className?: string;
  /** A newly added block opens from zero height on its first mount. */
  fresh?: boolean;
  /** False: a message takes its full height at once and only fades in; closing still folds. */
  grow?: boolean;
  onExited?: () => void;
  children?: ReactNode;
}

/**
 * A block that unfolds on appearance and folds its own height to zero on disappearance.
 * It stays in the DOM until the closing animation ends, turns around from its current height
 * when opened again, and changes nothing at once under prefers-reduced-motion.
 */
export function Fold({
  open,
  as: Tag = "div",
  className,
  fresh = false,
  grow = true,
  onExited,
  children,
  ...rest
}: FoldProps) {
  const [present, setPresent] = useState(open);
  const [folded, setFolded] = useState(!(open && !fresh));
  const ref = useRef<HTMLElement | null>(null);
  const animationRef = useRef<Animation | null>(null);
  const initializedRef = useRef(false);
  const openRef = useRef(open);
  openRef.current = open;
  const exitedRef = useRef(onExited);
  exitedRef.current = onExited;
  const lastChildrenRef = useRef<ReactNode>(children);
  if (open && children !== null && children !== undefined) lastChildrenRef.current = children;

  const show = open || present;

  // biome-ignore lint/correctness/useExhaustiveDependencies: a state change inside the effect must not restart it
  useLayoutEffect(() => {
    const el = ref.current;
    const stop = () => {
      const current = animationRef.current;
      animationRef.current = null;
      current?.cancel();
    };
    const reduced = reducedMotion();

    if (!initializedRef.current) {
      initializedRef.current = true;
      if (!open) return;
      if (el === null) return;
      if (!fresh || reduced) {
        stop();
        el.style.overflow = "";
        setPresent(true);
        setFolded(false);
        return;
      }
    }

    if (!open) {
      if (el === null || !present) return;
      keepScreenStill(false);
      const from = el.getBoundingClientRect().height;
      stop();
      if (reduced || from <= 0.5) {
        el.style.overflow = "";
        setFolded(true);
        setPresent(false);
        exitedRef.current?.();
        return;
      }
      setFolded(true);
      el.style.overflow = "clip";
      const animation = el.animate([{ height: `${from}px` }, { height: "0px" }], {
        duration: FOLD_MS,
        easing: FOLD_EASING,
        fill: "both",
      });
      animationRef.current = animation;
      animation.addEventListener("finish", () => {
        if (animationRef.current !== animation || openRef.current) return;
        setFolded(true);
        setPresent(false);
        exitedRef.current?.();
      });
      return;
    }

    const node = el;
    if (node === null) return;
    const reversed = animationRef.current?.playState === "running";
    const from = reversed ? node.getBoundingClientRect().height : 0;
    stop();
    setPresent(true);
    if (!folded) {
      node.style.overflow = "";
      return;
    }
    if (reduced || (!grow && !reversed)) {
      void getComputedStyle(node).opacity;
      node.style.overflow = "";
      setFolded(false);
      return;
    }
    const target = node.getBoundingClientRect().height;
    if (target <= 0.5) {
      node.style.overflow = "";
      setFolded(false);
      return;
    }
    // Let the browser record the folded style before it turns into the open style.
    void getComputedStyle(node).opacity;
    node.style.overflow = "clip";
    setFolded(false);
    const animation = node.animate([{ height: `${from}px` }, { height: `${target}px` }], {
      duration: FOLD_MS,
      easing: FOLD_EASING,
      fill: "both",
    });
    animationRef.current = animation;
    animation.addEventListener("finish", () => {
      if (animationRef.current !== animation) return;
      animationRef.current = null;
      if (!openRef.current) return;
      animation.cancel();
      node.style.overflow = "";
    });
  }, [open]);

  useLayoutEffect(
    () => () => {
      animationRef.current?.cancel();
      animationRef.current = null;
    },
    [],
  );

  if (!show) return null;

  const content = open ? children : lastChildrenRef.current;

  return createElement(
    Tag,
    {
      ...rest,
      ref,
      className: className === undefined ? "fold" : `fold ${className}`,
      "data-fold": folded ? "closed" : "open",
    },
    content,
  );
}

export interface PresenceEntry<T> {
  key: string;
  item: T;
  leaving: boolean;
  fresh: boolean;
}

/**
 * Keeps removed rows mounted while their Fold closes. Rows that return before the end
 * are reused in place, so Fold turns them around from the current height.
 */
export function usePresenceList<T>(
  items: T[],
  keyOf: (item: T) => string,
): { entries: PresenceEntry<T>[]; dismiss: (key: string) => void } {
  const [entries, setEntries] = useState<PresenceEntry<T>[]>(() =>
    items.map((item) => ({ key: keyOf(item), item, leaving: false, fresh: false })),
  );
  const lastItemsRef = useRef(new Map<string, T>());
  const byKey = new Map<string, T>();
  for (const item of items) {
    const key = keyOf(item);
    byKey.set(key, item);
    lastItemsRef.current.set(key, item);
  }
  const activeKeys = entries.filter((entry) => !entry.leaving).map((entry) => entry.key);
  const desiredKeys = items.map(keyOf);
  const changed =
    activeKeys.length !== desiredKeys.length ||
    activeKeys.some((key, index) => key !== desiredKeys[index]) ||
    entries.some((entry) => entry.leaving && byKey.has(entry.key));

  let rendered = entries;
  if (changed) {
    const next: PresenceEntry<T>[] = [];
    const seen = new Set<string>();
    for (const entry of entries) {
      const item = byKey.get(entry.key);
      if (item !== undefined) {
        next.push({ key: entry.key, item, leaving: false, fresh: entry.fresh });
        seen.add(entry.key);
      } else {
        next.push({
          ...entry,
          item: lastItemsRef.current.get(entry.key) ?? entry.item,
          leaving: true,
        });
      }
    }
    for (const item of items) {
      const key = keyOf(item);
      if (seen.has(key)) continue;
      seen.add(key);
      next.push({ key, item, leaving: false, fresh: true });
    }
    rendered = next;
    setEntries(next);
  }
  const dismiss = useCallback((key: string) => {
    setEntries((current) => current.filter((entry) => !(entry.key === key && entry.leaving)));
  }, []);
  return { entries: rendered, dismiss };
}
