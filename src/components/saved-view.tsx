"use client";

import { useSearchParams } from "next/navigation";
import {
  type CSSProperties,
  type FormEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { QUERY_LIMIT, SITTING_LABELS } from "@/catalog/filters";
import { DEFAULT_COLOR, formatDuration, inkFor, KIND_LABELS } from "@/home/format";
import type { HomeEntry, Kind, Sitting } from "@/home/types";
import { filterSaved, type SavedFilters } from "@/marks/filter";
import type { Status } from "@/marks/marks";
import { useShelf } from "@/marks/use-shelf";
import { reducedMotion } from "@/motion/engine";
import { keepScreenStill } from "@/motion/still";
import { Cover } from "./cover";
import {
  FOLD_EASING,
  FOLD_FADE_MS,
  FOLD_MS,
  FOLD_OPACITY_DELAY_MS,
  FOLD_SHIFT_PX,
  Fold,
} from "./fold";
import { SearchIcon } from "./icons";
import { PendingLink } from "./pending-link";
import { RecordCard } from "./record-blocks";
import { SelectField } from "./select-field";
import { ShelfPanel } from "./shelf-panel";

const KINDS = Object.entries(KIND_LABELS) as [Kind, string][];
const SITTINGS = Object.entries(SITTING_LABELS) as [Sitting, string][];
const EMPTY_FILTERS: SavedFilters = { query: "", topic: "", kind: "", sitting: "" };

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
}

interface GhostEntry extends GhostStyle {
  key: string;
  entry: HomeEntry;
}

interface PatchSnapshot {
  order: string[];
  height: number;
  entries: Map<string, HomeEntry>;
  rects: Map<string, GhostStyle>;
}

function slugOf(element: Element): string {
  const href = element.getAttribute("href") ?? "";
  return href.startsWith("/item/") ? href.slice("/item/".length) : "";
}

function GhostCard({ ghost }: { ghost: GhostEntry }) {
  const { entry } = ghost;
  const bg = entry.color ?? DEFAULT_COLOR;
  const duration = entry.link.durationMinutes;
  const style = { "--bg": bg, "--ink": inkFor(bg) } as CSSProperties;
  style.position = "absolute";
  style.left = `${ghost.left}px`;
  style.top = `${ghost.top}px`;
  style.width = `${ghost.width}px`;
  style.height = `${ghost.height}px`;
  style.zIndex = 2;
  style.pointerEvents = "none";
  style.background = "var(--bg)";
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
    <div className="fold-ghost" data-ghost-key={ghost.key} style={style} aria-hidden="true">
      <div className="thumb" style={ghost.thumb === undefined ? undefined : { width: ghost.thumb }}>
        <Cover entry={entry} loading="lazy" />
      </div>
      <div>
        <h3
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
          {KIND_LABELS[entry.kind]}
          {duration !== null ? (
            <>
              {" · "}
              <span className="nowrap">{formatDuration(duration)}</span>
            </>
          ) : null}
        </p>
      </div>
    </div>
  );
}

function takeSnapshot(
  root: HTMLElement,
  entries: HomeEntry[],
  cards: Map<string, HTMLElement>,
  naturalRects: Map<string, DOMRect>,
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
    });
  }
  return {
    order,
    height: height ?? root.getBoundingClientRect().height,
    entries: entryMap,
    rects,
  };
}

function SavedPatch({ entries }: { entries: HomeEntry[] }) {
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
    for (const element of root.querySelectorAll<HTMLElement>(":scope > .block:not(.fold-ghost)")) {
      const slug = slugOf(element);
      if (slug !== "") cards.set(slug, element);
    }
    const ghostPainted = new Map<string, { left: number; top: number; opacity: number }>();
    for (const element of root.querySelectorAll<HTMLElement>(":scope > .fold-ghost")) {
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
      snapshotRef.current = takeSnapshot(root, currentEntries, cards, naturalRects);
      return;
    }

    const heightRunning = heightAnimRef.current?.playState === "running";
    const fromHeight = heightRunning ? root.getBoundingClientRect().height : previous.height;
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
    const toHeight = naturalRootRect.height;

    if (reduced) {
      setGhosts((current) => (current.length === 0 ? current : []));
      snapshotRef.current = takeSnapshot(root, currentEntries, cards, naturalRects, toHeight);
      return;
    }

    const removed = previous.order.filter((slug) => !cards.has(slug) && previous.entries.has(slug));
    const addedGhosts: GhostEntry[] = [];
    for (const slug of removed) {
      const entry = previous.entries.get(slug);
      const rect = previous.rects.get(slug);
      if (entry === undefined || rect === undefined) continue;
      addedGhosts.push({ key: slug, entry, ...rect });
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

    if (Math.abs(toHeight - fromHeight) > 0.5) {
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
          const oldLeft = earlier.animated
            ? earlier.rect.left - naturalRootRect.left
            : previousLayout.left;
          const oldTop = earlier.animated
            ? earlier.rect.top - naturalRootRect.top
            : previousLayout.top;
          const dx = oldLeft - (nextRect.left - naturalRootRect.left);
          const dy = oldTop - (nextRect.top - naturalRootRect.top);
          if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
            animations.push(
              element.animate(
                [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
                { duration: FOLD_MS, easing: FOLD_EASING },
              ),
            );
          }
          if (earlier.opacity < 0.98) {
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
        if (painted !== undefined) {
          const nextRect = naturalRects.get(slug);
          const dx = nextRect === undefined ? 0 : painted.left - nextRect.left;
          const dy = nextRect === undefined ? 0 : painted.top - nextRect.top;
          if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
            animations.push(
              element.animate(
                [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }],
                { duration: FOLD_MS, easing: FOLD_EASING },
              ),
            );
          }
          if (painted.opacity < 1) {
            animations.push(
              element.animate([{ opacity: painted.opacity }, { opacity: 1 }], {
                duration: FOLD_FADE_MS,
                easing: "ease-out",
              }),
            );
          }
        } else {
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
    snapshotRef.current = takeSnapshot(root, currentEntries, cards, naturalRects, toHeight);
  }, [signature]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: every new ghost list starts its own fade
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (root === null) return;
    const present = new Map<string, HTMLElement>();
    for (const element of root.querySelectorAll<HTMLElement>(":scope > .fold-ghost")) {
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
      const fade = element.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: FOLD_FADE_MS,
        easing: "ease-out",
        fill: "forwards",
      });
      const slide = element.animate(
        [{ transform: "none" }, { transform: `translateY(-${FOLD_SHIFT_PX}px)` }],
        { duration: FOLD_MS, easing: FOLD_EASING, fill: "forwards" },
      );
      ghostAnimsRef.current.set(key, [fade, slide]);
      slide.addEventListener("finish", () => {
        if (!ghostAnimsRef.current.has(key)) return;
        ghostAnimsRef.current.delete(key);
        fade.cancel();
        slide.cancel();
        setGhosts((current) => current.filter((ghost) => ghost.key !== key));
      });
    }
  }, [ghosts]);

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
          loading="lazy"
        />
      ))}
      {/* Ghosts are divs, so :last-of-type among the card links still finds the last card. */}
      {ghosts.map((ghost) => (
        <GhostCard key={`ghost:${ghost.key}`} ghost={ghost} />
      ))}
    </div>
  );
}

function filtersFromParams(query: string): SavedFilters {
  const params = new URLSearchParams(query);
  const kind = params.get("kind") ?? "";
  const sitting = params.get("sitting") ?? "";
  return {
    query: (params.get("q") ?? "").slice(0, QUERY_LIMIT),
    topic: params.get("topic") ?? "",
    kind: KINDS.some(([id]) => id === kind) ? kind : "",
    sitting: SITTINGS.some(([id]) => id === sitting) ? sitting : "",
  };
}

function savedQuery(filters: SavedFilters): string {
  const params = new URLSearchParams();
  if (filters.query !== "") params.set("q", filters.query);
  if (filters.topic !== "") params.set("topic", filters.topic);
  if (filters.kind !== "") params.set("kind", filters.kind);
  if (filters.sitting !== "") params.set("sitting", filters.sitting);
  return params.toString();
}

function MarkSection({
  id,
  title,
  entries,
  open,
}: {
  id: string;
  title: string;
  entries: HomeEntry[];
  open: boolean;
}) {
  return (
    <Fold open={open} className="fold-section">
      <section className="more" aria-labelledby={id}>
        <div className="section-head wrap">
          <h2 id={id}>{title}</h2>
        </div>
        <SavedPatch entries={entries} />
      </section>
    </Fold>
  );
}

export function SavedView({ entries }: { entries: HomeEntry[] }) {
  const state = useShelf();
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();
  const [fields, setFields] = useState<SavedFilters>(() => filtersFromParams(queryString));
  const lastWrittenRef = useRef<string | null>(null);
  const ownWritesRef = useRef(new Set<string>());
  const queryRef = useRef(queryString);

  useEffect(() => {
    const changed = queryRef.current !== queryString;
    queryRef.current = queryString;
    if (ownWritesRef.current.has(queryString)) {
      if (queryString === lastWrittenRef.current) {
        ownWritesRef.current.clear();
        lastWrittenRef.current = null;
      }
      return;
    }
    ownWritesRef.current.clear();
    lastWrittenRef.current = null;
    if (changed) keepScreenStill();
    setFields(filtersFromParams(queryString));
  }, [queryString]);

  useEffect(() => {
    const onStorage = () => keepScreenStill();
    window.addEventListener("storage", onStorage, true);
    return () => window.removeEventListener("storage", onStorage, true);
  }, []);

  if (state === null) return null;

  const marks = state.shelf.marks;
  const bySlug = new Map(entries.map((entry) => [entry.slug, entry]));
  const want: HomeEntry[] = [];
  const on: HomeEntry[] = [];
  const done: HomeEntry[] = [];
  const no: HomeEntry[] = [];
  for (const slug of Object.keys(marks).reverse()) {
    const entry = bySlug.get(slug);
    if (entry === undefined) continue;
    const status: Status | undefined = marks[slug];
    if (status === "want") want.push(entry);
    else if (status === "on") on.push(entry);
    else if (status === "done") done.push(entry);
    else if (status === "no") no.push(entry);
  }

  const wantOpen = want.length > 0;
  const topics = Array.from(new Set(want.map((entry) => entry.topic))).sort((a, b) =>
    a.localeCompare(b, "ru"),
  );
  const active: SavedFilters = {
    ...fields,
    topic: topics.includes(fields.topic) ? fields.topic : "",
  };
  const shown = wantOpen ? filterSaved(want, active) : [];

  const write = (next: SavedFilters) => {
    const query = savedQuery(next);
    ownWritesRef.current.add(query);
    lastWrittenRef.current = query;
    window.history.replaceState(null, "", query === "" ? "/saved" : `/saved?${query}`);
  };
  const change = (patch: Partial<SavedFilters>) => {
    keepScreenStill();
    const next = { ...active, ...patch };
    setFields(next);
    write(next);
  };
  const reset = () => {
    keepScreenStill();
    setFields(EMPTY_FILTERS);
    write(EMPTY_FILTERS);
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
  };

  return (
    <>
      <Fold
        open={wantOpen}
        className="fold-branch"
        onLoseFocus={() => document.getElementById("main")?.focus({ preventScroll: true })}
      >
        <div className="wrap">
          <form onSubmit={submit}>
            <div className="filters">
              <label>
                Поиск
                <span className="field">
                  <input
                    type="search"
                    name="q"
                    placeholder="Название или автор"
                    maxLength={QUERY_LIMIT}
                    autoComplete="off"
                    value={active.query}
                    onChange={(event) =>
                      change({ query: event.target.value.slice(0, QUERY_LIMIT) })
                    }
                  />
                  <SearchIcon />
                </span>
              </label>
              <SelectField
                name="topic"
                label="Тема"
                value={active.topic}
                options={[
                  { value: "", label: "Все темы" },
                  ...topics.map((topic) => ({ value: topic, label: topic })),
                ]}
                onChange={(next) => change({ topic: next })}
              />
              <SelectField
                name="kind"
                label="Формат"
                value={active.kind}
                options={[
                  { value: "", label: "Все форматы" },
                  ...KINDS.map(([id, text]) => ({ value: id, label: text })),
                ]}
                onChange={(next) => change({ kind: next })}
              />
              <SelectField
                name="sitting"
                label="Длительность"
                value={active.sitting}
                options={[
                  { value: "", label: "Любая" },
                  ...SITTINGS.map(([id, text]) => ({ value: id, label: text })),
                ]}
                onChange={(next) => change({ sitting: next })}
              />
            </div>
          </form>
          <div className="row results">
            {/* biome-ignore lint/a11y/useSemanticElements: the contract asks for an element with role status */}
            <span role="status">Найдено · {shown.length}</span>
            <button type="button" className="link" onClick={reset}>
              Сбросить фильтры
            </button>
          </div>
        </div>
        <h2 className="sr">Результаты</h2>
      </Fold>
      <SavedPatch entries={shown} />
      <Fold open={wantOpen && shown.length === 0} className="fold-empty">
        <div className="empty wrap">
          <h2>Ничего не найдено</h2>
          <p>Измените запрос или сбросьте фильтры.</p>
        </div>
      </Fold>
      <Fold open={!wantOpen} className="fold-empty">
        <div className="empty wrap">
          <h2>Пока ничего не отложено</h2>
          <p>
            <PendingLink className="link" href="/catalog">
              В каталог
            </PendingLink>
          </p>
        </div>
      </Fold>
      <MarkSection id="on-heading" title="Слушаю" entries={on} open={on.length > 0} />
      <MarkSection id="done-heading" title="Дослушано" entries={done} open={done.length > 0} />
      <MarkSection id="no-heading" title="Не зашло" entries={no} open={no.length > 0} />
      <ShelfPanel />
    </>
  );
}
