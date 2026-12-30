"use client";

import {
  type CSSProperties,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { DEFAULT_COLOR, formatDuration, inkFor, KIND_LABELS, titleSize } from "@/home/format";
import { ACTIVITIES, currentPick, nextSlug, otherPicks, poolFor } from "@/home/recommend";
import { parseState, stateHref } from "@/home/state";
import type { Activity, HomeEntry, HomeState } from "@/home/types";
import { AddressWatcher } from "./address-watcher";
import { Art } from "./cover";
import { HomeControls } from "./home-controls";
import { OutIcon, ShuffleIcon, SoundIcon } from "./icons";
import {
  fadeDelayFor,
  fadeIn,
  holdInk,
  MOVE_EASING,
  paintDocumentBackground,
  prefersReducedMotion,
  QUICK_MS,
  setDocumentBackgroundInstant,
  WASH_DURATION,
  WASH_EASING,
  type WashFront,
} from "./page-motion";
import { PageTransition } from "./page-transition";
import { PendingLink } from "./pending-link";
import { RecordBlocks } from "./record-blocks";

const PHONE_QUERY = "(max-width: 740px)";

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
}

// Text that stays on screen through a record change: it swaps ink as the circle passes.
const STAYING_TEXT = [
  "header a",
  ".controls h2",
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
  const [state, setState] = useState<HomeState>(() => initialState);
  const stateRef = useRef(state);
  const skipWashRef = useRef(false);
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
    stateRef.current = actual;
    setState(actual);
  }, []);

  const pool = poolFor(entries, state.activity, state.time, state.pieces);
  const pick = currentPick(pool.entries, state.slug);
  const other = otherPicks(pool.entries, pick);
  const bg = pick?.color ?? DEFAULT_COLOR;
  const ink = inkFor(bg);
  const heading = ACTIVITIES.find((item) => item.id === state.activity)?.heading ?? "";
  const pickTitle = pick?.title ?? null;

  useEffect(() => {
    document.title = pickTitle === null ? "На слух" : `${pickTitle} — На слух`;
  }, [pickTitle]);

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
      for (const animation of fadeRef.current) animation.cancel();
      fadeRef.current = [];
      const layers = layersRef.current;
      layersRef.current = [];
      for (const layer of layers) {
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
        layer.anim.onfinish = null;
        layer.anim.cancel();
        layer.el.remove();
      }
      setDocumentBackgroundInstant(bg);
      paintedInkRef.current = ink;
      return;
    }

    const box = document.querySelector(".sleeve")?.getBoundingClientRect();
    const cx = box ? box.left + box.width / 2 : window.innerWidth / 2;
    const cy = box ? box.top + box.height / 2 : 0;
    const radius = Math.hypot(
      Math.max(cx, window.innerWidth - cx),
      Math.max(cy, window.innerHeight - cy),
    );

    const layerEl = document.createElement("div");
    layerEl.className = "wash-layer";
    layerEl.style.backgroundColor = bg;
    wash.append(layerEl);
    const spread = layerEl.animate(
      [
        { clipPath: `circle(0px at ${cx}px ${cy}px)` },
        { clipPath: `circle(${radius + 2}px at ${cx}px ${cy}px)` },
      ],
      { duration: WASH_DURATION, easing: WASH_EASING, fill: "forwards" },
    );
    const front = { circle: spread, cx, cy, radius: radius + 2, ink };
    const entry: WashLayer = { el: layerEl, bg, ink, front, anim: spread };
    layersRef.current.push(entry);
    spread.onfinish = () => {
      const layers = layersRef.current;
      const index = layers.indexOf(entry);
      if (index === -1) return;
      setDocumentBackgroundInstant(entry.bg);
      paintedInkRef.current = entry.ink;
      const removed = layers.splice(0, index + 1);
      for (const layer of removed) {
        layer.anim.onfinish = null;
        layer.anim.cancel();
        layer.el.remove();
      }
    };

    const targets: Element[] = [];
    const art = document.querySelector("main .art");
    if (art !== null) targets.push(art);
    for (const child of document.querySelectorAll(".feature .copy > :not(.actions)")) {
      targets.push(child);
    }
    const more = document.querySelector("main.home .more");
    if (more !== null) targets.push(more);
    const moreHead = more?.querySelector(".section-head") ?? null;
    fadeRef.current = fadeIn(targets, (element) => {
      const measured = element === more && moreHead !== null ? moreHead : element;
      return fadeDelayFor(measured, cx, cy, radius);
    });

    const fronts = layersRef.current.map((layer) => layer.front);
    for (const element of document.querySelectorAll(STAYING_TEXT)) {
      const held = holdInk(element, fronts, paintedInkRef.current);
      if (held !== null) fadeRef.current.push(held);
    }
  }, [bg, ink, pick?.id]);

  // The list below can change while the record stays. A wash fade declared above wins over this one.
  const listed = other.map((entry) => entry.slug).join();
  const shownListRef = useRef(listed);
  useLayoutEffect(() => {
    if (shownListRef.current === listed) return;
    shownListRef.current = listed;
    const patch = document.querySelector("main.home .more .patch");
    if (patch === null || prefersReducedMotion()) return;
    patch.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: QUICK_MS, easing: "ease-out" });
  }, [listed]);

  // The buttons under the title slide to their new place when its height changes.
  const actionsFromRef = useRef<number | null>(null);
  useLayoutEffect(() => {
    const from = actionsFromRef.current;
    actionsFromRef.current = null;
    const actions = document.querySelector(".feature .actions");
    if (from === null || actions === null || prefersReducedMotion()) return;
    for (const animation of actions.getAnimations()) animation.cancel();
    const shift = from - actions.getBoundingClientRect().top;
    if (Math.abs(shift) < 1) return;
    actions.animate([{ transform: `translateY(${shift}px)` }, { transform: "none" }], {
      duration: QUICK_MS,
      easing: MOVE_EASING,
    });
  });

  const apply = useCallback((next: HomeState) => {
    stateRef.current = next;
    // Read before the change; includes a slide still running, so it continues from there.
    actionsFromRef.current =
      document.querySelector(".feature .actions")?.getBoundingClientRect().top ?? null;
    // Together, so the address never names a record that is not on the screen.
    window.history.replaceState(null, "", stateHref(next));
    setState(next);
  }, []);

  // A pick stays only if it was in the list before the change and is in the new one:
  // a record named by the address but never on the screen must not surface later.
  const choose = (change: Partial<HomeState>) => {
    const current = stateRef.current;
    const next = { ...current, ...change };
    const listed = ({ activity, time, pieces }: HomeState) =>
      poolFor(entries, activity, time, pieces).entries.some((entry) => entry.slug === current.slug);
    apply({ ...next, slug: listed(current) && listed(next) ? current.slug : null });
  };

  const chooseActivity = (activity: Activity) => {
    if (activity !== stateRef.current.activity) choose({ activity });
  };

  const chooseTime = (time: number) => {
    if (time !== stateRef.current.time || stateRef.current.pieces) {
      choose({ time, pieces: false });
    }
  };

  const togglePieces = () => choose({ pieces: !stateRef.current.pieces });

  const chooseAnother = () => {
    const current = stateRef.current;
    const currentPool = poolFor(entries, current.activity, current.time, current.pieces).entries;
    if (currentPool.length < 2) return;
    const shown = currentPick(currentPool, current.slug);
    apply({ ...current, slug: nextSlug(currentPool, shown?.slug ?? null) });
  };

  const kindLabel = pick === null ? null : KIND_LABELS[pick.kind];
  const actionWord = pick?.link.isSearch ? "Искать" : "Слушать";
  const size = pick === null ? "" : titleSize(pick.title);

  const record = (
    <article key="record" className="feature wrap">
      {pick === null ? (
        <div className="copy">
          <h1>Пока пусто</h1>
          <p className="note">Под это дело записей ещё нет.</p>
        </div>
      ) : (
        <>
          <Art entry={pick} />
          <div className={size === "" ? "copy" : `copy ${size}`}>
            <div className="meta">
              <SoundIcon />
              <span>{KIND_LABELS[pick.kind]}</span>
              <span>{pick.topic}</span>
              {pick.link.durationMinutes !== null ? (
                <span>
                  <span className="nowrap">{formatDuration(pick.link.durationMinutes)}</span>
                </span>
              ) : null}
            </div>
            <h1>
              <PendingLink href={`/item/${pick.slug}`}>{pick.title}</PendingLink>
            </h1>
            {kindLabel !== null && pick.author.toLowerCase() !== kindLabel.toLowerCase() ? (
              <p className="author">{pick.author}</p>
            ) : null}
            {pick.note !== null && pick.note !== "" ? <p className="note">{pick.note}</p> : null}
            {pool.fallback ? (
              <p className="note">Под такое время ничего нет, вот ближайшее.</p>
            ) : null}
            <div className="actions">
              <a
                className="action"
                href={pick.link.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${actionWord} · ${pick.link.source} (в новой вкладке)`}
              >
                <span className="cap">
                  {actionWord}
                  <OutIcon />
                  <svg className="sound" viewBox="0 0 40 56" aria-hidden="true">
                    <path d="M6 13Q18 28 6 43" />
                    <path d="M12 5Q30 28 12 51" />
                  </svg>
                </span>
              </a>
              {pool.entries.length >= 2 ? (
                <button type="button" className="link another" onClick={chooseAnother}>
                  <ShuffleIcon />
                  Другое
                </button>
              ) : null}
            </div>
            <p className="platform">
              {pick.link.source}
              {pick.link.paid ? " · платно" : ""}
            </p>
          </div>
        </>
      )}
    </article>
  );

  const controls = (
    <HomeControls
      key="controls"
      activity={state.activity}
      time={state.time}
      pieces={state.pieces}
      phone={phone}
      onActivity={chooseActivity}
      onTime={chooseTime}
      onPieces={togglePieces}
    />
  );

  const more = <RecordBlocks key="more" heading={heading} entries={other} />;

  return (
    <PageTransition>
      <div className="page" style={{ "--bg": bg, "--ink": ink } as CSSProperties}>
        <Suspense fallback={null}>
          <AddressWatcher onChange={syncAddress} />
        </Suspense>
        <div className="wash" ref={washRef} aria-hidden="true" />
        {children}
        <main id="main" tabIndex={-1} className="home">
          <span className="sr" aria-live="polite">
            {pickTitle ?? ""}
          </span>
          {phone ? [controls, record, more] : [record, controls, more]}
        </main>
      </div>
    </PageTransition>
  );
}
