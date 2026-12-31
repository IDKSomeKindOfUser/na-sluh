"use client";

import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { entryColor } from "@/home/drawn";
import { formatDuration, inkFor } from "@/home/format";
import type { HomeEntry } from "@/home/types";
import { useLang } from "@/i18n/client";
import { stripLang } from "@/i18n/lang";
import { sharedTexts } from "@/i18n/shared";
import { reducedMotion } from "@/motion/engine";
import { keepScreenStill } from "@/motion/still";
import { Cover } from "./cover";
import { FOLD_EASING, FOLD_FADE_MS, FOLD_MS, FOLD_OPACITY_DELAY_MS, FOLD_SHIFT_PX } from "./fold";
import { RecordCard } from "./record-blocks";

/** The old look of a card that changes its size is gone before the new one appears. */
const MELT_MS = 150;

/** By then the moving cover has left the place of the new text. */
const COVER_CLEAR_MS = 230;

/** Offscreen cards only travel: their old text, ghosts and fades cannot be seen and are skipped. */
const VIEW_MARGIN = 120;

function nearViewport(left: number, top: number, width: number, height: number): boolean {
  return (
    left + width > -VIEW_MARGIN &&
    left < window.innerWidth + VIEW_MARGIN &&
    top + height > -VIEW_MARGIN &&
    top < window.innerHeight + VIEW_MARGIN
  );
}

function rectNearViewport(rect: DOMRect): boolean {
  return nearViewport(rect.left, rect.top, rect.width, rect.height);
}

interface GhostStyle {
  left: number;
  top: number;
  width: number;
  height: number;
  h3?: string;
  h3Weight?: string;
  h3Line?: string;
  h3Letter?: string;
  p?: string;
  pWeight?: string;
  pLine?: string;
  pMargin?: string;
  thumb?: string;
  imgMax?: string;
  flexDirection?: string;
  alignItems?: string;
  justifyContent?: string;
  textAlign?: string;
  padding?: string;
  gap?: string;
  /** The picture itself. */
  cover?: Box;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface GhostEntry extends GhostStyle {
  key: string;
  entry: HomeEntry;
  /** The card stays but changes its size: its old text goes to the new place and melts there. */
  into?: Box;
}

interface PatchSnapshot {
  order: string[];
  height: number;
  entries: Map<string, HomeEntry>;
  rects: Map<string, GhostStyle>;
}

function slugOf(element: Element): string {
  const href = element.getAttribute("href") ?? "";
  const { path } = stripLang(href);
  return path.startsWith("/item/") ? path.slice("/item/".length) : "";
}

/** Where the pictures of the cards are, counted from the corner of the mosaic. */
function coversOf(root: DOMRect, cards: Map<string, HTMLElement>): Map<string, Box> {
  const covers = new Map<string, Box>();
  for (const [slug, element] of cards) {
    const rect = element
      .querySelector(":scope > .thumb :is(img, .missing)")
      ?.getBoundingClientRect();
    if (rect === undefined || rect.width === 0) continue;
    const { width, height } = rect;
    covers.set(slug, { left: rect.left - root.left, top: rect.top - root.top, width, height });
  }
  return covers;
}

/** The cover of a card that changes its size goes to its new place and never fades. */
function carryCover(root: DOMRect, element: HTMLElement, from: Box): Animation | undefined {
  const thumb = element.querySelector<HTMLElement>(":scope > .thumb");
  const now = coversOf(root, new Map([["", element]])).get("");
  if (thumb === null || now === undefined) return undefined;
  const scale = from.width / now.width;
  const frame = thumb.getBoundingClientRect();
  // The thumb grows from its own centre, and the picture may stand off it.
  const shift = (start: "left" | "top", size: "width" | "height") => {
    const centre = frame[start] - root[start] + frame[size] / 2;
    const off = now[start] + now[size] / 2 - centre;
    return from[start] + from[size] / 2 - centre - off * scale;
  };
  return thumb.animate(
    [
      {
        translate: `${shift("left", "width")}px ${shift("top", "height")}px`,
        scale: `${scale}`,
      },
      { translate: "0px 0px", scale: "1" },
    ],
    { duration: FOLD_MS, easing: FOLD_EASING },
  );
}

function GhostCard({ ghost }: { ghost: GhostEntry }) {
  const lang = useLang();
  const { entry } = ghost;
  const bg = entryColor(entry);
  const duration = entry.link.durationMinutes;
  const style = { "--bg": bg, "--ink": inkFor(bg) } as CSSProperties;
  style.position = "absolute";
  style.left = `${ghost.left}px`;
  style.top = `${ghost.top}px`;
  style.width = `${ghost.width}px`;
  style.height = `${ghost.height}px`;
  style.zIndex = ghost.into === undefined ? 2 : 4;
  style.pointerEvents = "none";
  // Under a text that melts lies the card itself, with its cover.
  if (ghost.into === undefined) style.background = "var(--bg)";
  style.color = "var(--ink)";
  if (ghost.flexDirection !== undefined) {
    style.flexDirection = ghost.flexDirection as CSSProperties["flexDirection"];
  }
  if (ghost.alignItems !== undefined) style.alignItems = ghost.alignItems;
  if (ghost.justifyContent !== undefined) style.justifyContent = ghost.justifyContent;
  if (ghost.textAlign !== undefined) {
    style.textAlign = ghost.textAlign as CSSProperties["textAlign"];
  }
  if (ghost.padding !== undefined) style.padding = ghost.padding;
  if (ghost.gap !== undefined) style.gap = ghost.gap;
  if (ghost.imgMax !== undefined) {
    (style as CSSProperties & Record<string, string>)["--ghost-img-max"] = ghost.imgMax;
  }
  return (
    <div
      className={ghost.into === undefined ? "fold-ghost" : "melt-ghost"}
      data-ghost-key={ghost.key}
      style={style}
      aria-hidden="true"
    >
      <div
        className="thumb"
        style={{
          width: ghost.thumb,
          visibility: ghost.into === undefined ? undefined : "hidden",
        }}
      >
        <Cover entry={entry} loading="eager" lang={lang} />
      </div>
      <div>
        <h3
          lang="ru"
          style={{
            fontSize: ghost.h3,
            fontWeight: ghost.h3Weight,
            lineHeight: ghost.h3Line,
            letterSpacing: ghost.h3Letter,
          }}
        >
          {entry.title}
        </h3>
        <p
          style={{
            fontSize: ghost.p,
            fontWeight: ghost.pWeight,
            lineHeight: ghost.pLine,
            marginTop: ghost.pMargin,
          }}
        >
          {sharedTexts(lang).kinds[entry.kind]}
          {duration !== null ? (
            <>
              {" · "}
              <span className="nowrap">{formatDuration(duration, lang)}</span>
            </>
          ) : null}
        </p>
        {entry.playable === true ? (
          <div className="cue">
            <svg aria-hidden="true" className="i-play" viewBox="0 0 24 24">
              <path
                d="M6 4.8q0-2 2-1l12 7.3q1.5.9 0 1.8L8 20.2q-2 1-2-1Z"
                fill="currentColor"
                stroke="none"
              />
            </svg>
            <span>
              {entry.kind === "podcast"
                ? sharedTexts(lang).listenEpisodesHere
                : sharedTexts(lang).listenHere}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function takeSnapshot(
  root: HTMLElement,
  entries: HomeEntry[],
  cards: Map<string, HTMLElement>,
  naturalRects: Map<string, DOMRect>,
  covers: Map<string, Box>,
  height?: number,
): PatchSnapshot {
  const rootRect = root.getBoundingClientRect();
  const bySlug = new Map(entries.map((entry) => [entry.slug, entry]));
  const order: string[] = [];
  const entryMap = new Map<string, HomeEntry>();
  const rects = new Map<string, GhostStyle>();
  for (const [slug, element] of cards) {
    const entry = bySlug.get(slug);
    const rect = naturalRects.get(slug);
    if (entry === undefined || rect === undefined) continue;
    order.push(slug);
    entryMap.set(slug, entry);
    const h3 = element.querySelector("h3");
    const p = element.querySelector("p");
    const thumb = element.querySelector(".thumb");
    const img = element.querySelector(".thumb img");
    const cardStyle = getComputedStyle(element);
    const h3Style = h3 === null ? null : getComputedStyle(h3);
    const pStyle = p === null ? null : getComputedStyle(p);
    const thumbStyle = thumb === null ? null : getComputedStyle(thumb);
    const imgStyle = img === null ? null : getComputedStyle(img);
    rects.set(slug, {
      left: rect.left - rootRect.left,
      top: rect.top - rootRect.top,
      width: rect.width,
      height: rect.height,
      h3: h3Style?.fontSize,
      h3Weight: h3Style?.fontWeight,
      h3Line: h3Style?.lineHeight,
      h3Letter: h3Style?.letterSpacing,
      p: pStyle?.fontSize,
      pWeight: pStyle?.fontWeight,
      pLine: pStyle?.lineHeight,
      pMargin: pStyle?.marginTop,
      thumb: thumbStyle?.width,
      imgMax: imgStyle?.maxHeight,
      flexDirection: cardStyle.flexDirection,
      alignItems: cardStyle.alignItems,
      justifyContent: cardStyle.justifyContent,
      textAlign: cardStyle.textAlign,
      padding: cardStyle.padding,
      gap: cardStyle.gap,
      cover: covers.get(slug),
    });
  }
  return {
    order,
    height: height ?? root.getBoundingClientRect().height,
    entries: entryMap,
    rects,
  };
}

/**
 * The mosaic of cards that changes its content in place: the cards that stay move to their new
 * places, the new ones appear and the old ones melt. `seen` is how many the first screen shows.
 */
export function MovingPatch({ entries, seen = 0 }: { entries: HomeEntry[]; seen?: number }) {
  const lang = useLang();
  const rootRef = useRef<HTMLDivElement>(null);
  const snapshotRef = useRef<PatchSnapshot>({
    order: [],
    height: 0,
    entries: new Map(),
    rects: new Map(),
  });
  const firstRef = useRef(true);
  const cardAnimsRef = useRef(new Map<string, Animation[]>());
  const ghostAnimsRef = useRef(new Map<string, Animation[]>());
  const heightAnimRef = useRef<Animation | null>(null);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const [ghosts, setGhosts] = useState<GhostEntry[]>([]);
  const signature = entries.map((entry) => entry.slug).join("|");

  // biome-ignore lint/correctness/useExhaustiveDependencies: the slug list is the whole layout key
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (root === null) return;
    const currentEntries = entriesRef.current;
    const cards = new Map<string, HTMLElement>();
    for (const element of root.querySelectorAll<HTMLElement>(":scope > .block")) {
      const slug = slugOf(element);
      if (slug !== "") cards.set(slug, element);
    }
    const ghostPainted = new Map<string, { left: number; top: number; opacity: number }>();
    for (const element of root.querySelectorAll<HTMLElement>(":scope > [data-ghost-key]")) {
      const key = element.getAttribute("data-ghost-key") ?? "";
      if (key === "") continue;
      const rect = element.getBoundingClientRect();
      const opacity = Number.parseFloat(getComputedStyle(element).opacity);
      ghostPainted.set(key, {
        left: rect.left,
        top: rect.top,
        opacity: Number.isFinite(opacity) ? opacity : 0,
      });
    }
    const previous = snapshotRef.current;
    const reduced = reducedMotion();

    if (firstRef.current) {
      firstRef.current = false;
      const naturalRects = new Map<string, DOMRect>();
      for (const [slug, element] of cards) naturalRects.set(slug, element.getBoundingClientRect());
      const covers = coversOf(root.getBoundingClientRect(), cards);
      snapshotRef.current = takeSnapshot(root, currentEntries, cards, naturalRects, covers);
      return;
    }

    const heightRunning = heightAnimRef.current?.playState === "running";
    const fromHeight = heightRunning ? root.getBoundingClientRect().height : previous.height;
    const paintedCovers = coversOf(root.getBoundingClientRect(), cards);
    const before = new Map<string, { rect: DOMRect; opacity: number; animated: boolean }>();
    for (const [slug, element] of cards) {
      if (!previous.entries.has(slug)) continue;
      const style = getComputedStyle(element);
      const animated = (cardAnimsRef.current.get(slug) ?? []).some(
        (animation) => animation.playState === "running",
      );
      before.set(slug, {
        rect: element.getBoundingClientRect(),
        opacity: Number.parseFloat(style.opacity),
        animated,
      });
    }

    for (const animations of cardAnimsRef.current.values()) {
      for (const animation of animations) animation.cancel();
    }
    cardAnimsRef.current.clear();
    heightAnimRef.current?.cancel();
    heightAnimRef.current = null;
    root.style.alignContent = "";
    root.style.gridAutoRows = "";
    root.style.overflow = "";

    const naturalRootRect = root.getBoundingClientRect();
    const naturalRects = new Map<string, DOMRect>();
    for (const [slug, element] of cards) naturalRects.set(slug, element.getBoundingClientRect());
    const naturalCovers = coversOf(naturalRootRect, cards);
    const toHeight = naturalRootRect.height;

    if (reduced) {
      setGhosts((current) => (current.length === 0 ? current : []));
      snapshotRef.current = takeSnapshot(
        root,
        currentEntries,
        cards,
        naturalRects,
        naturalCovers,
        toHeight,
      );
      return;
    }

    const removed = previous.order.filter((slug) => !cards.has(slug) && previous.entries.has(slug));
    const addedGhosts: GhostEntry[] = [];
    for (const slug of removed) {
      const entry = previous.entries.get(slug);
      const rect = previous.rects.get(slug);
      if (entry === undefined || rect === undefined) continue;
      if (
        !nearViewport(
          naturalRootRect.left + rect.left,
          naturalRootRect.top + rect.top,
          rect.width,
          rect.height,
        )
      ) {
        continue;
      }
      addedGhosts.push({ key: slug, entry, ...rect });
    }
    if (Math.abs(toHeight - fromHeight) > 0.5) {
      // Growing starts from the small height, and a page shorter than the scroll position would
      // throw the screen to the top. The page is already at its full length here, so it is held.
      if (toHeight > fromHeight) keepScreenStill(false);
      root.style.alignContent = "start";
      root.style.gridAutoRows = "max-content";
      root.style.overflow = "clip";
      const animation = root.animate([{ height: `${fromHeight}px` }, { height: `${toHeight}px` }], {
        duration: FOLD_MS,
        easing: FOLD_EASING,
        fill: "both",
      });
      heightAnimRef.current = animation;
      animation.addEventListener("finish", () => {
        if (heightAnimRef.current !== animation) return;
        heightAnimRef.current = null;
        animation.cancel();
        root.style.alignContent = "";
        root.style.gridAutoRows = "";
        root.style.overflow = "";
      });
    }

    for (const [slug, element] of cards) {
      const animations: Animation[] = [];
      const previousLayout = previous.rects.get(slug);
      if (previous.entries.has(slug) && previousLayout !== undefined) {
        const earlier = before.get(slug);
        const nextRect = naturalRects.get(slug);
        if (earlier !== undefined && nextRect !== undefined) {
          const visible =
            rectNearViewport(nextRect) ||
            nearViewport(
              naturalRootRect.left + previousLayout.left,
              naturalRootRect.top + previousLayout.top,
              previousLayout.width,
              previousLayout.height,
            );
          const oldLeft = earlier.animated
            ? earlier.rect.left - naturalRootRect.left
            : previousLayout.left;
          const oldTop = earlier.animated
            ? earlier.rect.top - naturalRootRect.top
            : previousLayout.top;
          const { width: oldWidth, height: oldHeight } = earlier.animated
            ? earlier.rect
            : previousLayout;
          const { width, height } = nextRect;
          const left = nextRect.left - naturalRootRect.left;
          const top = nextRect.top - naturalRootRect.top;
          const dx = oldLeft - left;
          const dy = oldTop - top;
          // It goes over the cards that leave: two fading titles never meet.
          const from: Keyframe = { transform: `translate(${dx}px, ${dy}px)`, zIndex: 3 };
          const to: Keyframe = { transform: "none", zIndex: 3 };
          const resized = Math.abs(oldWidth - width) > 1 || Math.abs(oldHeight - height) > 1;
          if (resized) {
            // The margins give back the difference, so the neighbours keep their places.
            Object.assign(from, {
              width: `${oldWidth}px`,
              height: `${oldHeight}px`,
              marginRight: `${width - oldWidth}px`,
              marginBottom: `${height - oldHeight}px`,
            });
            Object.assign(to, {
              width: `${width}px`,
              height: `${height}px`,
              marginRight: "0px",
              marginBottom: "0px",
            });
            const entry = previous.entries.get(slug);
            if (entry !== undefined && visible) {
              addedGhosts.push({
                ...previousLayout,
                key: slug,
                entry,
                left: oldLeft,
                top: oldTop,
                width: oldWidth,
                height: oldHeight,
                into: { left, top, width, height },
              });
            }
          }
          if (visible && resized) {
            // The old text melts first, then the new one appears: two titles never mix.
            for (const part of element.querySelectorAll(":scope > :not(.thumb)")) {
              animations.push(
                part.animate([{ opacity: 0 }, { opacity: 1 }], {
                  duration: 200,
                  delay: COVER_CLEAR_MS,
                  easing: "ease-out",
                  fill: "backwards",
                }),
              );
            }
          }
          // Every card travels, seen or not: the grid under the visible ones must not jump.
          if (resized || Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
            animations.push(
              element.animate([from, to], { duration: FOLD_MS, easing: FOLD_EASING }),
            );
          }
          const cover = earlier.animated ? paintedCovers.get(slug) : previousLayout.cover;
          if (visible && resized && cover !== undefined) {
            const carried = carryCover(naturalRootRect, element, cover);
            if (carried !== undefined) animations.push(carried);
          }
          if (visible && earlier.opacity < 0.98) {
            animations.push(
              element.animate([{ opacity: earlier.opacity }, { opacity: 1 }], {
                duration: FOLD_FADE_MS,
                easing: "ease-out",
              }),
            );
          }
        }
      } else {
        const painted = ghostPainted.get(slug);
        const nextRect = naturalRects.get(slug);
        const visible = nextRect !== undefined && rectNearViewport(nextRect);
        if (painted !== undefined) {
          const dx = nextRect === undefined ? 0 : painted.left - nextRect.left;
          const dy = nextRect === undefined ? 0 : painted.top - nextRect.top;
          if (visible && (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5)) {
            animations.push(
              element.animate(
                [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
                { duration: FOLD_MS, easing: FOLD_EASING },
              ),
            );
          }
          if (visible && painted.opacity < 1) {
            animations.push(
              element.animate([{ opacity: painted.opacity }, { opacity: 1 }], {
                duration: FOLD_FADE_MS,
                easing: "ease-out",
              }),
            );
          }
        } else if (visible) {
          animations.push(
            element.animate([{ opacity: 0 }, { opacity: 1 }], {
              duration: FOLD_FADE_MS,
              delay: FOLD_OPACITY_DELAY_MS,
              easing: "ease-out",
              fill: "backwards",
            }),
          );
          animations.push(
            element.animate(
              [{ transform: `translateY(-${FOLD_SHIFT_PX}px)` }, { transform: "none" }],
              { duration: FOLD_MS, easing: FOLD_EASING },
            ),
          );
        }
      }
      if (animations.length > 0) cardAnimsRef.current.set(slug, animations);
    }

    // The same card can melt again before its last ghost is gone: that one starts anew.
    for (const { key } of addedGhosts) {
      for (const animation of ghostAnimsRef.current.get(key) ?? []) animation.cancel();
      ghostAnimsRef.current.delete(key);
    }
    setGhosts((current) => {
      const kept = current.filter(
        (ghost) => !cards.has(ghost.key) && !addedGhosts.some((next) => next.key === ghost.key),
      );
      const next = [...kept, ...addedGhosts];
      return next.length === current.length && next.every((ghost, i) => ghost === current[i])
        ? current
        : next;
    });

    snapshotRef.current = takeSnapshot(
      root,
      currentEntries,
      cards,
      naturalRects,
      naturalCovers,
      toHeight,
    );
  }, [signature]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (root === null) return;
    const present = new Map<string, HTMLElement>();
    for (const element of root.querySelectorAll<HTMLElement>(":scope > [data-ghost-key]")) {
      const key = element.getAttribute("data-ghost-key") ?? "";
      if (key !== "") present.set(key, element);
    }
    for (const [key, animations] of ghostAnimsRef.current) {
      if (present.has(key)) continue;
      for (const animation of animations) animation.cancel();
      ghostAnimsRef.current.delete(key);
    }
    if (reducedMotion()) {
      if (present.size > 0) setGhosts((current) => (current.length === 0 ? current : []));
      return;
    }
    for (const [key, element] of present) {
      if (ghostAnimsRef.current.has(key)) continue;
      const into = ghosts.find((ghost) => ghost.key === key)?.into;
      const fade = element.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: into === undefined ? FOLD_FADE_MS : MELT_MS,
        easing: "ease-out",
        fill: "forwards",
      });
      const { left, top, width, height } = element.style;
      const slide = element.animate(
        into === undefined
          ? [{ transform: "none" }, { transform: `translateY(-${FOLD_SHIFT_PX}px)` }]
          : [
              { left, top, width, height },
              {
                left: `${into.left}px`,
                top: `${into.top}px`,
                width: `${into.width}px`,
                height: `${into.height}px`,
              },
            ],
        { duration: FOLD_MS, easing: FOLD_EASING, fill: "forwards" },
      );
      ghostAnimsRef.current.set(key, [fade, slide]);
      slide.addEventListener("finish", () => {
        // Not cancelled here: until React removes the ghost it must stay invisible.
        if (ghostAnimsRef.current.get(key)?.[1] !== slide) return;
        setGhosts((current) => current.filter((ghost) => ghost.key !== key));
      });
    }
  }, [ghosts]);

  // The places are remembered for the next change, so a new window size must update them.
  useEffect(() => {
    const root = rootRef.current;
    if (root === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const moves = [...cardAnimsRef.current.values()].flat();
      if (heightAnimRef.current !== null) return;
      if (moves.some((animation) => animation.playState === "running")) return;
      const cards = new Map<string, HTMLElement>();
      const rects = new Map<string, DOMRect>();
      const corner = root.getBoundingClientRect();
      for (const element of root.querySelectorAll<HTMLElement>(":scope > .block")) {
        cards.set(slugOf(element), element);
        rects.set(slugOf(element), element.getBoundingClientRect());
      }
      const covers = coversOf(corner, cards);
      snapshotRef.current = takeSnapshot(root, entriesRef.current, cards, rects, covers);
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(
    () => () => {
      heightAnimRef.current?.cancel();
      heightAnimRef.current = null;
      for (const animations of cardAnimsRef.current.values()) {
        for (const animation of animations) animation.cancel();
      }
      for (const animations of ghostAnimsRef.current.values()) {
        for (const animation of animations) animation.cancel();
      }
    },
    [],
  );

  return (
    <div ref={rootRef} className="patch saved-patch">
      {entries.map((entry, index) => (
        <RecordCard
          key={entry.slug}
          entry={entry}
          neighbour={entries[(index + 1) % entries.length] ?? entry}
          loading={index < seen ? "eager" : "lazy"}
          lang={lang}
        />
      ))}
      {/* Ghosts are divs, so :last-of-type among the card links still finds the last card. */}
      {ghosts.map((ghost) => (
        <GhostCard key={`ghost:${ghost.key}`} ghost={ghost} />
      ))}
    </div>
  );
}
