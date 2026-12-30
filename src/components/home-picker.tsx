"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  type CSSProperties,
  type ReactNode,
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
import { Art } from "./cover";
import { HomeControls } from "./home-controls";
import { OutIcon, ShuffleIcon, SoundIcon } from "./icons";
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

export function HomePicker({ entries, children }: { entries: HomeEntry[]; children?: ReactNode }) {
  const urlKey = useSearchParams().toString();
  const [state, setState] = useState<HomeState>(() => parseAddress(urlKey));
  const stateRef = useRef(state);
  const phone = useSyncExternalStore(subscribePhone, phoneSnapshot, serverPhoneSnapshot);

  // The address bar is the truth. useSearchParams only says that something changed:
  // after our own replaceState it can arrive late, with an address already left behind.
  // biome-ignore lint/correctness/useExhaustiveDependencies: urlKey is the trigger
  useEffect(() => {
    const actual = parseAddress(window.location.search);
    if (stateHref(actual) === stateHref(stateRef.current)) return;
    stateRef.current = actual;
    setState(actual);
  }, [urlKey]);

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

  // The new colour spreads in a circle from the cover, over the old one kept on <html>.
  // A plain layer, not a view transition: that one swallows clicks while it runs.
  const washRef = useRef<HTMLDivElement>(null);
  const shownId = useRef(pick?.id);
  useLayoutEffect(() => {
    const paint = () => {
      document.documentElement.style.backgroundColor = bg;
    };
    const wash = washRef.current;
    const changed = shownId.current !== pick?.id;
    shownId.current = pick?.id;
    if (!changed || !wash || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      paint();
      return;
    }
    const box = document.querySelector(".sleeve")?.getBoundingClientRect();
    const x = box ? box.left + box.width / 2 : window.innerWidth / 2;
    const y = box ? box.top + box.height / 2 : 0;
    const radius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );
    const spread = wash.animate(
      [
        { clipPath: `circle(0px at ${x}px ${y}px)` },
        { clipPath: `circle(${radius + 2}px at ${x}px ${y}px)` },
      ],
      { duration: 460, easing: "cubic-bezier(.22,.62,.28,1)" },
    );
    spread.onfinish = paint;
    return () => spread.cancel();
  }, [bg, pick?.id]);

  const apply = useCallback((next: HomeState) => {
    stateRef.current = next;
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
              <Link href={`/item/${pick.slug}`}>{pick.title}</Link>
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
                {actionWord}
                <OutIcon />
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
    <div className="page" style={{ "--bg": bg, "--ink": ink } as CSSProperties}>
      <div className="wash" ref={washRef} aria-hidden="true" />
      {children}
      <main className="home">
        <span className="sr" aria-live="polite">
          {pickTitle ?? ""}
        </span>
        {phone ? [controls, record, more] : [record, controls, more]}
      </main>
    </div>
  );
}
