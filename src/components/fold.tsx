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
  /** Called on closing when focus is inside, so it can move to something that stays. */
  onLoseFocus?: () => void;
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
  onLoseFocus,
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
  const loseFocusRef = useRef(onLoseFocus);
  loseFocusRef.current = onLoseFocus;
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
      const active = document.activeElement;
      el.inert = true;
      if (active !== null && el.contains(active)) loseFocusRef.current?.();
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
    node.inert = false;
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
 * Merges wanted live rows with leaving rows. Live rows follow `items`; a leaving row stays
 * next to its last former live neighbour. Returns `entries` itself when nothing changed.
 */
export function mergePresence<T>(
  entries: PresenceEntry<T>[],
  items: T[],
  keyOf: (item: T) => string,
  lastItems: ReadonlyMap<string, T>,
): PresenceEntry<T>[] {
  const live = new Set(items.map(keyOf));
  const previousByKey = new Map<string, PresenceEntry<T>>();
  const leavingAfter = new Map<string, PresenceEntry<T>[]>();
  const leading: PresenceEntry<T>[] = [];
  let anchor: string | null = null;

  for (const entry of entries) {
    if (live.has(entry.key)) {
      previousByKey.set(entry.key, entry);
      anchor = entry.key;
      continue;
    }
    const item = lastItems.get(entry.key) ?? entry.item;
    const leaving =
      entry.leaving && entry.item === item ? entry : { ...entry, item, leaving: true };
    if (anchor === null) {
      leading.push(leaving);
    } else {
      const list = leavingAfter.get(anchor);
      if (list === undefined) leavingAfter.set(anchor, [leaving]);
      else list.push(leaving);
    }
  }

  const next: PresenceEntry<T>[] = [...leading];
  for (const item of items) {
    const key = keyOf(item);
    const previous = previousByKey.get(key);
    let entry: PresenceEntry<T>;
    if (previous === undefined) {
      entry = { key, item, leaving: false, fresh: true };
    } else if (previous.leaving || previous.item !== item) {
      entry = { key, item, leaving: false, fresh: previous.fresh };
    } else {
      entry = previous;
    }
    next.push(entry);
    const leaving = leavingAfter.get(key);
    if (leaving !== undefined) next.push(...leaving);
  }

  if (next.length !== entries.length) return next;
  for (let index = 0; index < next.length; index += 1) {
    if (next[index] !== entries[index]) return next;
  }
  return entries;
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
  for (const item of items) {
    lastItemsRef.current.set(keyOf(item), item);
  }
  const merged = mergePresence(entries, items, keyOf, lastItemsRef.current);
  const shapeChanged =
    merged.length !== entries.length ||
    merged.some((entry, index) => {
      const previous = entries[index];
      return (
        previous === undefined ||
        previous.key !== entry.key ||
        previous.leaving !== entry.leaving ||
        previous.fresh !== entry.fresh
      );
    });
  if (shapeChanged) setEntries(merged);
  const dismiss = useCallback((key: string) => {
    lastItemsRef.current.delete(key);
    setEntries((current) => {
      const next = current.filter((entry) => !(entry.key === key && entry.leaving));
      return next.length === current.length ? current : next;
    });
  }, []);
  return { entries: merged, dismiss };
}
