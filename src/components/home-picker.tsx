"use client";

import {
  type CSSProperties,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { entryColor } from "@/home/drawn";
import { DEFAULT_COLOR, formatDuration, inkFor, KIND_LABELS, titleSize } from "@/home/format";
import { ACTIVITIES, currentPick, nextSlug, otherPicks, poolFor } from "@/home/recommend";
import { parseState, stateHref } from "@/home/state";
import type { Activity, HomeEntry, HomeState } from "@/home/types";
import { useLang, useTexts } from "@/i18n/client";
import { localPath } from "@/i18n/lang";
import { sourceButtonLabel, sourceLabelLang } from "@/i18n/sources";
import { sourceName, topicName } from "@/i18n/topics";
import { createShuffle, primeCovers, type ShuffleController } from "@/motion/shuffle";
import { keepScreenStill } from "@/motion/still";
import { AddressWatcher } from "./address-watcher";
import { Art, Cover } from "./cover";
import { HomeControls } from "./home-controls";
import { OutIcon, PlayIcon, ShuffleIcon, SoundIcon } from "./icons";
import {
  FAST_MS,
  holdInk,
  MOVE_EASING,
  paintDocumentBackground,
  prefersReducedMotion,
  setDocumentBackgroundInstant,
  WASH_DURATION,
  WASH_EASING,
  WASH_REACH,
  type WashFront,
  washReachMs,
} from "./page-motion";
import { PageTransition } from "./page-transition";
import { PendingLink } from "./pending-link";
import { RecordBlocks } from "./record-blocks";

const PHONE_QUERY = "(max-width: 740px)";

/** Two other records from the pool, shown behind the front sleeve during the flick. */
function fillersFor(entries: HomeEntry[], entry: HomeEntry): [HomeEntry, HomeEntry] {
  const count = entries.length;
  const index = entries.indexOf(entry);
  const next = entries[(index + 1) % count];
  const others: HomeEntry[] = [];
  for (let step = 2; step < count; step++) {
    const candidate = entries[(index + step) % count];
    if (candidate !== undefined && candidate !== entry && candidate !== next)
      others.push(candidate);
  }
  if (others.length === 0) {
    const only = next ?? entry;
    return [only, only];
  }
  const first = others[0] ?? entry;
  const second = others[1] ?? first;
  return [first, second];
}

function subscribePhone(callback: () => void): () => void {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

function phoneSnapshot(): boolean {
  return window.matchMedia(PHONE_QUERY).matches;
}

function serverPhoneSnapshot(): boolean {
  return false;
}

function parseAddress(urlKey: string): HomeState {
  const search = new URLSearchParams(urlKey);
  const params: Record<string, string | string[] | undefined> = {};
  for (const key of new Set(search.keys())) {
    const values = search.getAll(key);
    params[key] = values.length > 1 ? values : values[0];
  }
  return parseState(params);
}

interface WashLayer {
  el: HTMLDivElement;
  bg: string;
  ink: string;
  front: WashFront;
  anim: Animation;
  /** The old screen under this layer. */
  below: HTMLElement[];
}

/** A piece of the screen as it was before the change. */
interface Leaving {
  el: HTMLElement;
  /** The circles that were still opening it when it had to leave, one for each of its parts. */
  opening: (Animation | null)[];
}

const FEATURE = "main.home > .feature";
const HEADING = "main.home .more > .section-head";
const LIST = "main.home .more > .patch";

const circles = new WeakSet<Animation>();

/** What opens in the circle. The buttons under the record stay on the screen and slide. */
function partsOf(root: Element): Element[] {
  return root.matches(".feature")
    ? [...root.querySelectorAll(":scope > .art, .copy > :not(.actions)")]
    : [root];
}

/** A picture of the screen, taken before the change: it stays until the circle covers it. */
function takeScreen(): Leaving[] {
  if (prefersReducedMotion()) return [];
  const taken: Leaving[] = [];
  for (const root of document.querySelectorAll<HTMLElement>(`${FEATURE}, ${HEADING}, ${LIST}`)) {
    const box = root.getBoundingClientRect();
    if (box.top >= window.innerHeight || box.bottom <= 0) continue;
    const el = root.cloneNode(true) as HTMLElement;
    // The live buttons lie above the picture, so it only keeps their place.
    const actions = el.querySelector<HTMLElement>(".actions");
    if (actions !== null) {
      actions.style.height = `${root.querySelector<HTMLElement>(".actions")?.offsetHeight ?? 0}px`;
      actions.replaceChildren();
    }
    for (const ink of el.querySelectorAll(".ink")) ink.remove();
    for (const stack of el.querySelectorAll(".shuffle-stack")) stack.remove();
    for (const held of el.querySelectorAll("[data-held], [data-down]")) {
      held.removeAttribute("data-held");
      held.removeAttribute("data-down");
    }
    for (const named of el.querySelectorAll<HTMLElement>('[style*="view-transition"]')) {
      named.style.viewTransitionName = "none";
    }
    for (const image of el.querySelectorAll("img")) {
      image.loading = "eager";
      image.decoding = "sync";
    }
    el.inert = true;
    el.style.left = `${box.left}px`;
    el.style.top = `${box.top}px`;
    el.style.width = `${box.width}px`;
    el.style.height = `${box.height}px`;
    const style = getComputedStyle(root);
    el.style.color = style.color;
    for (const name of ["--bg", "--ink", "--accent"]) {
      el.style.setProperty(name, style.getPropertyValue(name));
    }
    const opening = partsOf(root).map(
      (part) => part.getAnimations().find((animation) => circles.has(animation)) ?? null,
    );
    taken.push({ el, opening });
  }
  return taken;
}

/** What stays on the screen and moves when the new record is taller or shorter. */
const SLIDING = [`${FEATURE} .actions`, "main.home .controls"];

/** How long it moves to its new height. */
const MOVE_MS = 260;

const WASH_TIMING = { duration: WASH_DURATION, easing: WASH_EASING };

/** Lays a piece of the old screen under the page. Its own circle goes on from where it was. */
function layBelow({ el, opening }: Leaving, wash: Element) {
  wash.append(el);
  const parts = partsOf(el);
  opening.forEach((circle, index) => {
    if (!(circle?.effect instanceof KeyframeEffect)) return;
    const frames = circle.effect.getKeyframes();
    const copy = parts[index]?.animate(frames, { ...WASH_TIMING, fill: "forwards" });
    if (copy !== undefined) copy.currentTime = circle.currentTime;
    circle.cancel();
  });
  const from = window.scrollY;
  const follow = () => {
    if (!el.isConnected) window.removeEventListener("scroll", follow);
    else el.style.translate = `0 ${from - window.scrollY}px`;
  };
  window.addEventListener("scroll", follow, { passive: true });
}

/** Measure the new screen before any of the circles change its styles. */
function openingFor(part: Element, cx: number, cy: number, radius: number) {
  const box = part.getBoundingClientRect();
  // The cover is turned, and the circle starts from its centre.
  const at = part.matches(".art") ? "50% 50%" : `${cx - box.left}px ${cy - box.top}px`;
  const frames = [0, radius].map((r) => ({ clipPath: `circle(${r}px at ${at})` }));
  return () => circles.add(part.animate(frames, WASH_TIMING));
}

/** How far from the centre the circle must come before a sliding part may move. */
function slideReach(part: Element, shift: number, cx: number, cy: number): number {
  const box = (part.matches(".actions") ? part.firstElementChild : part)?.getBoundingClientRect();
  if (box === undefined) return 0;
  const near = Math.max(box.left - cx, 0, cx - box.right);
  const far = Math.max(cx - box.left, box.right - cx);
  // The wide block going up waits for the circle to cover the old text along its whole edge.
  const across = shift > 0 && part.matches(".controls") ? far : near;
  return Math.hypot(across, box.top - cy);
}

/** Where the circle starts: the centre of the cover. */
function washCircle(): { cx: number; cy: number; radius: number } {
  const box = document.querySelector(`${FEATURE} .sleeve`)?.getBoundingClientRect();
  const cx = box ? box.left + box.width / 2 : window.innerWidth / 2;
  const cy = box ? box.top + box.height / 2 : 0;
  const farthest = Math.hypot(
    Math.max(cx, window.innerWidth - cx),
    Math.max(cy, window.innerHeight - cy),
  );
  return { cx, cy, radius: farthest * WASH_REACH };
}

// Text that stays on screen through a record change: it swaps ink as the circle passes.
const STAYING_TEXT = [
  "header a",
  ".controls h2",
  ".controls .recordings",
  ".controls .duration",
  ".controls .toggle",
  ".controls .ends span",
  ".controls .ticks",
  ".actions .another",
].join(", ");

export function HomePicker({
  entries,
  initialState,
  children,
}: {
  entries: HomeEntry[];
  initialState: HomeState;
  children?: ReactNode;
}) {
  const lang = useLang();
  const t = useTexts();
  const [state, setState] = useState<HomeState>(() => initialState);
  const stateRef = useRef(state);
  const pendingPress = useRef<(() => void) | null>(null);
  const [warm, setWarm] = useState(false);
  const [crate, setCrate] = useState(false);
  const skipWashRef = useRef(false);
  const leavingRef = useRef<Leaving[]>([]);
  const shuffleRef = useRef<ShuffleController | null>(null);
  const stackHostRef = useRef<HTMLDivElement>(null);
  const sourcesRef = useRef<HTMLDivElement>(null);
  const phone = useSyncExternalStore(subscribePhone, phoneSnapshot, serverPhoneSnapshot);

  // Server render and hydration use initialState. If the address already names another state,
  // take it in a layout effect before the first paint, without starting the colour wash.
  useLayoutEffect(() => {
    const actual = parseAddress(window.location.search);
    if (stateHref(actual) === stateHref(stateRef.current)) return;
    skipWashRef.current = true;
    stateRef.current = actual;
    setState(actual);
  }, []);

  useEffect(() => {
    skipWashRef.current = false;
  }, []);

  // The address bar is the truth. AddressWatcher only says that something changed:
  // after our own replaceState it can arrive late, with an address already left behind.
  const syncAddress = useCallback(() => {
    const actual = parseAddress(window.location.search);
    if (stateHref(actual) === stateHref(stateRef.current)) return;
    pendingPress.current = null;
    stateRef.current = actual;
    shuffleRef.current?.remove();
    leavingRef.current = takeScreen();
    setState(actual);
  }, []);

  const pool = poolFor(entries, state.activity, state.time, state.pieces);
  const pick = currentPick(pool.entries, state.slug);
  const other = otherPicks(pool.entries, pick);
  const bg = pick === null ? DEFAULT_COLOR : entryColor(pick);
  const ink = inkFor(bg);
  const heading = t.activities[state.activity]?.heading ?? "";
  const pickTitle = pick?.title ?? null;

  useEffect(() => {
    document.title =
      pickTitle === null ? t.site.name : t.record.titleWithSite(pickTitle, t.site.name);
  }, [pickTitle, t]);

  // The new colour spreads in a circle from the cover. Every change adds a layer
  // above the old ones, so a rapid click never rolls the screen back to an older colour.
  // A plain layer, not a view transition: that one swallows clicks while it runs.
  const washRef = useRef<HTMLDivElement>(null);
  const layersRef = useRef<WashLayer[]>([]);
  const fadeRef = useRef<Animation[]>([]);
  const shownId = useRef(pick?.id);
  // Ink of the last colour that finished spreading: the one <html> has.
  const paintedInkRef = useRef<string>(ink);

  useLayoutEffect(() => {
    return () => {
      pendingPress.current = null;
      for (const animation of fadeRef.current) animation.cancel();
      fadeRef.current = [];
      const layers = layersRef.current;
      layersRef.current = [];
      for (const layer of layers) {
        for (const el of layer.below) el.remove();
        layer.anim.onfinish = null;
        layer.anim.cancel();
        layer.el.remove();
      }
    };
  }, []);

  useLayoutEffect(() => {
    const wash = washRef.current;
    const changed = shownId.current !== pick?.id;
    shownId.current = pick?.id;

    for (const animation of fadeRef.current) animation.cancel();
    fadeRef.current = [];

    if (!changed || !wash) {
      paintDocumentBackground(bg);
      paintedInkRef.current = ink;
      return;
    }

    if (skipWashRef.current) {
      skipWashRef.current = false;
      setDocumentBackgroundInstant(bg);
      paintedInkRef.current = ink;
      return;
    }

    if (prefersReducedMotion()) {
      const layers = layersRef.current;
      layersRef.current = [];
      for (const layer of layers) {
        for (const el of layer.below) el.remove();
        layer.anim.onfinish = null;
        layer.anim.cancel();
        layer.el.remove();
      }
      setDocumentBackgroundInstant(bg);
      paintedInkRef.current = ink;
      return;
    }

    const { cx, cy, radius } = washCircle();
    const old = leavingRef.current;
    leavingRef.current = [];
    const roots = document.querySelectorAll(`${FEATURE}, ${HEADING}, ${LIST}`);
    const openings = [...roots].flatMap(partsOf).map((part) => openingFor(part, cx, cy, radius));
    for (const piece of old) layBelow(piece, wash);
    for (const open of openings) open();

    const layerEl = document.createElement("div");
    layerEl.className = "wash-layer";
    layerEl.style.backgroundColor = bg;
    wash.append(layerEl);
    const spread = layerEl.animate(
      [
        { clipPath: `circle(0px at ${cx}px ${cy}px)` },
        { clipPath: `circle(${radius}px at ${cx}px ${cy}px)` },
      ],
      { duration: WASH_DURATION, easing: WASH_EASING, fill: "forwards" },
    );
    const front = { circle: spread, cx, cy, radius, ink };
    const entry: WashLayer = {
      el: layerEl,
      bg,
      ink,
      front,
      anim: spread,
      below: old.map(({ el }) => el),
    };
    layersRef.current.push(entry);
    spread.onfinish = () => {
      const layers = layersRef.current;
      const index = layers.indexOf(entry);
      if (index === -1) return;
      setDocumentBackgroundInstant(entry.bg);
      paintedInkRef.current = entry.ink;
      const removed = layers.splice(0, index + 1);
      for (const layer of removed) {
        for (const el of layer.below) el.remove();
        layer.anim.onfinish = null;
        layer.anim.cancel();
        layer.el.remove();
      }
    };

    const fronts = layersRef.current.map((layer) => layer.front);
    for (const element of document.querySelectorAll(STAYING_TEXT)) {
      const held = holdInk(element, fronts, paintedInkRef.current);
      if (held !== null) fadeRef.current.push(held);
    }
  }, [bg, ink, pick?.id]);

  // The list below can change while the record stays: the same circle, without the new colour.
  const listed = other.map((entry) => entry.slug).join();
  const shownListRef = useRef(listed);
  useLayoutEffect(() => {
    if (shownListRef.current === listed) return;
    shownListRef.current = listed;
    const old = leavingRef.current;
    leavingRef.current = [];
    const wash = washRef.current;
    const list = document.querySelector(LIST);
    if (old.length === 0 || wash === null || list === null) return;
    const { cx, cy, radius } = washCircle();
    const openList = openingFor(list, cx, cy, radius);
    // Where the new list is shorter nothing covers the old one, so it melts away.
    const melt = (el: HTMLElement, duration: number) => {
      el.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration,
        easing: "ease-in-out",
        fill: "forwards",
      }).onfinish = () => el.remove();
    };
    for (const piece of old) {
      if (piece.el.matches(".feature")) continue;
      layBelow(piece, wash);
      piece.el.querySelector(":scope > .link")?.remove();
      melt(piece.el, piece.el.matches(".patch") ? WASH_DURATION : FAST_MS);
    }
    openList();
    // One title at a time: the new one waits until the old one is gone. The link does not change.
    document.querySelector(`${HEADING} h2`)?.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: FAST_MS,
      delay: FAST_MS,
      easing: "ease-in-out",
      fill: "backwards",
    });
  }, [listed]);

  // The buttons under the title and the controls slide to their new places when its height changes.
  const slidingFromRef = useRef<(number | undefined)[] | null>(null);
  const slidesRef = useRef<Animation[]>([]);
  useLayoutEffect(() => {
    const from = slidingFromRef.current;
    slidingFromRef.current = null;
    if (from === null || prefersReducedMotion()) return;
    for (const slide of slidesRef.current) slide.cancel();
    slidesRef.current = [];
    const { cx, cy, radius } = washCircle();
    const running = layersRef.current.at(-1)?.anim.playState === "running";
    const moves = SLIDING.map((selector, index) => {
      const part = document.querySelector(selector);
      const top = from[index];
      if (part === null || top === undefined) return undefined;
      const shift = top - part.getBoundingClientRect().top;
      if (Math.abs(shift) < 1) return undefined;
      // They start when the circle is near: earlier they would lie over the old text.
      const reach = washReachMs(slideReach(part, shift, cx, cy), radius);
      return { part, shift, reach };
    });
    for (const move of moves) {
      if (move === undefined) continue;
      const { part, shift, reach } = move;
      slidesRef.current.push(
        part.animate([{ transform: `translateY(${shift}px)` }, { transform: "none" }], {
          duration: MOVE_MS,
          delay: running ? Math.max(0, reach - 30) : 0,
          easing: MOVE_EASING,
          fill: "backwards",
        }),
      );
    }
  });

  const apply = useCallback(
    (next: HomeState, keepShuffle = false) => {
      if (!keepShuffle) shuffleRef.current?.remove();
      stateRef.current = next;
      leavingRef.current = takeScreen();
      // Read before the change; includes a slide still running, so it continues from there.
      slidingFromRef.current = SLIDING.map(
        (selector) => document.querySelector(selector)?.getBoundingClientRect().top,
      );
      keepScreenStill();
      // Together, so the address never names a record that is not on the screen.
      window.history.replaceState(null, "", stateHref(next, lang));
      setState(next);
    },
    [lang],
  );

  // A pick stays only if it was in the list before the change and is in the new one:
  // a record named by the address but never on the screen must not surface later.
  const choose = (change: Partial<HomeState>) => {
    const current = stateRef.current;
    const next = { ...current, ...change };
    const listed = ({ activity, time, pieces }: HomeState) =>
      poolFor(entries, activity, time, pieces).entries.some((entry) => entry.slug === current.slug);
    apply({ ...next, slug: listed(current) && listed(next) ? current.slug : null });
  };

  // Let the button and its gesture paint first. A second input must see the
  // preceding choice even if it arrives before the browser draws that frame.
  const afterPress = (change: () => void) => {
    pendingPress.current?.();
    if (prefersReducedMotion()) {
      change();
      return;
    }
    const commit = () => {
      if (pendingPress.current !== commit) return;
      pendingPress.current = null;
      flushSync(change);
    };
    pendingPress.current = commit;
    requestAnimationFrame(() => window.setTimeout(commit, 0));
  };

  const chooseActivity = (activity: Activity) => {
    afterPress(() => {
      if (activity !== stateRef.current.activity) choose({ activity });
    });
  };

  const chooseTime = (time: number) => {
    pendingPress.current?.();
    if (time !== stateRef.current.time || stateRef.current.pieces) {
      choose({ time, pieces: false });
    }
  };

  const togglePieces = () => afterPress(() => choose({ pieces: !stateRef.current.pieces }));

  const chooseAnother = () => {
    const current = stateRef.current;
    const currentPool = poolFor(entries, current.activity, current.time, current.pieces).entries;
    if (currentPool.length < 2) return;
    const shown = currentPick(currentPool, current.slug);
    const slug = nextSlug(currentPool, shown?.slug ?? null);
    const to = currentPick(currentPool, slug);
    if (shown === null || to === null) return;
    const fillersFrom = fillersFor(currentPool, shown);
    const fillersTo = fillersFor(currentPool, to);
    const host = stackHostRef.current;
    const sources = sourcesRef.current;
    apply({ ...current, slug }, true);
    if (host === null || sources === null) return;
    const makeSleeve = (entry: HomeEntry): HTMLElement | null => {
      const source = sources.querySelector<HTMLElement>(
        `[data-shuffle-slug="${CSS.escape(entry.slug)}"]`,
      );
      if (source === null) return null;
      const clone = source.cloneNode(true) as HTMLElement;
      for (const img of clone.querySelectorAll("img")) {
        img.loading = "eager";
        img.decoding = "sync";
        img.draggable = false;
      }
      return clone;
    };
    shuffleRef.current ??= createShuffle();
    shuffleRef.current.turn({
      host,
      makeSleeve,
      from: shown,
      fillersFrom,
      to,
      fillersTo,
    });
  };

  const kindLabel = pick === null ? null : KIND_LABELS[pick.kind];
  const external = pick !== null && pick.playable !== true;
  const namesPlatform = external && pick.link.isSearch !== true;
  const actionWord =
    pick === null
      ? ""
      : pick.link.isSearch
        ? t.action.search
        : external
          ? sourceButtonLabel(lang, pick.link.source)
          : t.record.listenHere;
  const topic = pick === null ? null : topicName(lang, pick.topic);
  const source = pick === null ? null : sourceName(lang, pick.link.source);
  const size = pick === null ? "" : titleSize(pick.title);

  const record = (
    <article key="record" className="feature wrap">
      {pick === null ? (
        <div className="copy">
          <h1>{t.home.emptyTitle}</h1>
          <p className="note">{t.home.emptyText}</p>
        </div>
      ) : (
        <>
          <Art entry={pick} lang={lang} />
          <div className={size === "" ? "copy" : `copy ${size}`}>
            <div className="meta">
              <SoundIcon />
              <span>{t.kinds[pick.kind]}</span>
              <span lang={topic?.lang}>{topic?.text}</span>
              {pick.link.durationMinutes !== null ? (
                <span>
                  <span className="nowrap">{formatDuration(pick.link.durationMinutes, lang)}</span>
                </span>
              ) : null}
            </div>
            <h1 lang="ru">
              <PendingLink href={localPath(lang, `/item/${pick.slug}`)}>{pick.title}</PendingLink>
            </h1>
            {kindLabel !== null && pick.author.toLowerCase() !== kindLabel.toLowerCase() ? (
              <p className="author" lang="ru">
                {pick.author}
              </p>
            ) : null}
            {pick.note !== null && pick.note !== "" ? (
              <p className="note" lang="ru">
                {pick.note}
              </p>
            ) : null}
            {pool.fallback ? <p className="note">{t.home.fallback}</p> : null}
            <div className="actions">
              {pick.playable === true ? (
                <PendingLink className="action" href={localPath(lang, `/item/${pick.slug}`)}>
                  <span className="cap">
                    <PlayIcon />
                    {t.record.listenHere}
                  </span>
                </PendingLink>
              ) : (
                <a
                  className="action"
                  href={pick.link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={
                    pick.link.isSearch
                      ? t.a11y.actionAria(actionWord, source?.text ?? pick.link.source)
                      : t.a11y.newTabName(actionWord)
                  }
                >
                  <span className="cap">
                    <span
                      className="action-label"
                      lang={
                        pick.link.isSearch ? undefined : sourceLabelLang(lang, pick.link.source)
                      }
                    >
                      {actionWord}
                    </span>
                    <OutIcon />
                    <svg className="sound" viewBox="0 0 40 56" aria-hidden="true">
                      <path d="M6 13Q18 28 6 43" />
                      <path d="M12 5Q30 28 12 51" />
                    </svg>
                  </span>
                </a>
              )}
              <button
                type="button"
                className="link another"
                data-none={pool.entries.length < 2 || undefined}
                onClick={() => afterPress(chooseAnother)}
              >
                <ShuffleIcon />
                {t.home.another}
              </button>
            </div>
            {source !== null && (!namesPlatform || pick.link.paid) ? (
              <p className="platform" lang={namesPlatform ? undefined : source.lang}>
                {namesPlatform ? null : source.text}
                {!namesPlatform && pick.link.paid ? " · " : null}
                {pick.link.paid ? t.record.paid : null}
              </p>
            ) : null}
          </div>
        </>
      )}
      <div ref={stackHostRef} className="shuffle-host" aria-hidden="true" />
    </article>
  );

  const controls = (
    <HomeControls
      key="controls"
      state={state}
      phone={phone}
      onActivity={chooseActivity}
      onTime={chooseTime}
      onPieces={togglePieces}
    />
  );

  const more = (
    <RecordBlocks
      key="more"
      heading={heading}
      entries={other}
      lang={lang}
      seen={warm ? other.length : 0}
    />
  );

  // The crate must not compete with the cover on the screen for the network.
  useEffect(() => {
    let timer = 0;
    const fill = () => {
      timer = window.setTimeout(() => setCrate(true), 300);
    };
    if (document.readyState === "complete") fill();
    else window.addEventListener("load", fill, { once: true });
    return () => {
      window.removeEventListener("load", fill);
      clearTimeout(timer);
    };
  }, []);

  // The next few covers wait in the DOM, loaded and decoded before the crate is flicked.
  const sourceEntries: HomeEntry[] = [];
  if (crate && pool.entries.length > 1 && pick !== null) {
    const start = Math.max(0, pool.entries.indexOf(pick));
    const count = Math.min(pool.entries.length, 6);
    for (let step = 0; step < count; step++) {
      const entry = pool.entries[(start + step) % pool.entries.length];
      if (entry !== undefined && !sourceEntries.some((item) => item.slug === entry.slug)) {
        sourceEntries.push(entry);
      }
    }
  }

  useEffect(() => {
    primeCovers(sourceEntries);
  });

  // Keep the temporary stack over the cover while the record under it changes height.
  useLayoutEffect(() => {
    shuffleRef.current?.place();
  });

  useEffect(() => {
    return () => {
      shuffleRef.current?.remove();
      shuffleRef.current = null;
    };
  }, []);

  // The covers of the neighbouring choices are ready before the key is pressed.
  const prime = () => {
    setWarm(true);
    for (const { id } of ACTIVITIES) {
      for (const { cover } of poolFor(entries, id, state.time, state.pieces).entries.slice(0, 8)) {
        if (cover !== null) new Image().src = cover.src;
      }
    }
  };
  const warmUp = (target: EventTarget) => {
    if (warm || !(target instanceof Element) || target.closest(".controls") === null) return;
    prime();
  };

  // A tap gives no hover before the press, so the same is done in the first quiet moment.
  const primeWhenIdle = useEffectEvent(() => {
    if (!warm) prime();
  });
  useEffect(() => {
    let idle = 0;
    // Safari has no requestIdleCallback; the delay alone is enough there.
    const timer = window.setTimeout(() => {
      if ("requestIdleCallback" in window) idle = window.requestIdleCallback(() => primeWhenIdle());
      else primeWhenIdle();
    }, 1500);
    return () => {
      window.clearTimeout(timer);
      if (idle !== 0) window.cancelIdleCallback(idle);
    };
  }, []);

  return (
    <PageTransition>
      <div className="page" style={{ "--bg": bg, "--ink": ink } as CSSProperties}>
        <Suspense fallback={null}>
          <AddressWatcher onChange={syncAddress} />
        </Suspense>
        <div className="wash home" ref={washRef} aria-hidden="true" />
        {children}
        <main
          id="main"
          tabIndex={-1}
          className="home"
          onPointerOver={(event) => warmUp(event.target)}
          onFocus={(event) => warmUp(event.target)}
        >
          <span className="sr" aria-live="polite" lang={pickTitle === null ? undefined : "ru"}>
            {pickTitle ?? ""}
          </span>
          {phone ? [controls, record, more] : [record, controls, more]}
        </main>
        <div ref={sourcesRef} className="shuffle-pool" hidden aria-hidden="true">
          {sourceEntries.map((entry) => {
            const color = entryColor(entry);
            const cover = entry.cover;
            const shape = cover === null ? "" : cover.width < cover.height ? " portrait" : "";
            return (
              <span
                key={entry.slug}
                data-shuffle-slug={entry.slug}
                className={`sleeve${shape}`}
                style={{ "--bg": color, "--ink": inkFor(color) } as CSSProperties}
              >
                <Cover entry={entry} loading="eager" lang={lang} />
              </span>
            );
          })}
        </div>
      </div>
    </PageTransition>
  );
}
