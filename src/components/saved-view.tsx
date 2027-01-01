"use client";

import { useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { QUERY_LIMIT, SITTING_LABELS } from "@/catalog/filters";
import { KIND_LABELS } from "@/home/format";
import type { HomeEntry, Kind, Sitting } from "@/home/types";
import { useLang, useTexts } from "@/i18n/client";
import { localPath } from "@/i18n/lang";
import { topicName } from "@/i18n/topics";
import { filterSaved, type SavedFilters } from "@/marks/filter";
import type { Status } from "@/marks/marks";
import { loadSavedEntries, savedEntry } from "@/marks/saved-entries";
import { useShelf } from "@/marks/use-shelf";
import { keepScreenStill } from "@/motion/still";
import { FilterDisclosure } from "./filter-disclosure";
import { Fold } from "./fold";
import { SearchIcon } from "./icons";
import { MovingPatch } from "./moving-patch";
import { PendingLink } from "./pending-link";
import { SelectField } from "./select-field";
import { ShelfPanel } from "./shelf-panel";

const KINDS = Object.keys(KIND_LABELS) as Kind[];
const SITTINGS = Object.keys(SITTING_LABELS) as Sitting[];
const EMPTY_FILTERS: SavedFilters = { query: "", topic: "", kind: "", sitting: "" };

function filtersFromParams(query: string): SavedFilters {
  const params = new URLSearchParams(query);
  const kind = params.get("kind") ?? "";
  const sitting = params.get("sitting") ?? "";
  return {
    query: (params.get("q") ?? "").slice(0, QUERY_LIMIT),
    topic: params.get("topic") ?? "",
    kind: KINDS.some((id) => id === kind) ? kind : "",
    sitting: SITTINGS.some((id) => id === sitting) ? sitting : "",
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
        <MovingPatch entries={entries} />
      </section>
    </Fold>
  );
}

export function SavedView() {
  const lang = useLang();
  const t = useTexts();
  const state = useShelf();
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();
  const [fields, setFields] = useState<SavedFilters>(() => filtersFromParams(queryString));
  const lastWrittenRef = useRef<string | null>(null);
  const ownWritesRef = useRef(new Set<string>());
  const queryRef = useRef(queryString);
  const [failed, setFailed] = useState(false);
  const [answered, setAnswered] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [slow, setSlow] = useState(false);
  const [, setVersion] = useState(0);
  const retryRef = useRef<HTMLButtonElement>(null);
  const refocusRetry = useRef(false);
  const unknownRef = useRef(new Set<string>());

  const markedSlugs = state === null ? [] : Object.keys(state.shelf.marks);
  const missing = markedSlugs.filter(
    (slug) => savedEntry(slug) === undefined && !unknownRef.current.has(slug),
  );
  const marksKey = JSON.stringify(markedSlugs);
  const hasLoaded = markedSlugs.some((slug) => savedEntry(slug) !== undefined);
  const pending = missing.length > 0;
  const loading = pending && !failed;
  const firstWaiting = loading && !answered;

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

  useEffect(() => {
    if (!firstWaiting) {
      setSlow(false);
      return;
    }
    const timer = window.setTimeout(() => setSlow(true), 400);
    return () => window.clearTimeout(timer);
  }, [firstWaiting]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: missing comes from the marks and the remembered answers
  useEffect(() => {
    if (state === null) return;
    if (missing.length === 0) {
      setAnswered(true);
      setFailed(false);
      return;
    }
    const controller = new AbortController();
    let alive = true;
    setFailed(false);
    void loadSavedEntries(missing, controller.signal, (unknown) => {
      if (!alive) return;
      for (const slug of unknown) unknownRef.current.add(slug);
      setAnswered(true);
      setVersion((value) => value + 1);
    }).catch(() => {
      if (!alive || controller.signal.aborted) return;
      setFailed(true);
    });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [state === null, marksKey, attempt]);

  useEffect(() => {
    if (failed) {
      if (refocusRetry.current) {
        refocusRetry.current = false;
        retryRef.current?.focus({ preventScroll: true });
      }
      return;
    }
    if (!loading) refocusRetry.current = false;
  }, [failed, loading]);

  if (state === null) return null;

  const marks = state.shelf.marks;
  const bySlug = new Map<string, HomeEntry>();
  for (const slug of Object.keys(marks)) {
    const entry = savedEntry(slug);
    if (entry !== undefined) bySlug.set(slug, entry);
  }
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
    topicName(lang, a).text.localeCompare(topicName(lang, b).text, lang),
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
    window.history.replaceState(
      null,
      "",
      localPath(lang, query === "" ? "/saved" : `/saved?${query}`),
    );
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
  const retry = () => {
    refocusRetry.current = true;
    setFailed(false);
    setAttempt((value) => value + 1);
  };
  const showResults = !firstWaiting && (!failed || hasLoaded);
  const errorBlock = (
    <div className="empty wrap saved-message">
      <div role="alert">
        <h2>{t.saved.loadFailed}</h2>
        <p>{t.saved.loadFailedText}</p>
      </div>
      <button ref={retryRef} type="button" className="action" onClick={retry}>
        <span className="cap">{t.saved.retry}</span>
      </button>
    </div>
  );

  return (
    <>
      {showResults ? (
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
                    {t.search.label}
                    <span className="field">
                      <input
                        type="search"
                        name="q"
                        placeholder={t.search.placeholder}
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
                  <FilterDisclosure activeValues={[active.topic, active.kind, active.sitting]}>
                    <SelectField
                      name="topic"
                      label={t.filter.topic}
                      value={active.topic}
                      options={[
                        { value: "", label: t.filter.allTopics },
                        ...topics.map((topic) => {
                          const name = topicName(lang, topic);
                          return { value: topic, label: name.text, lang: name.lang };
                        }),
                      ]}
                      onChange={(next) => change({ topic: next })}
                    />
                    <SelectField
                      name="kind"
                      label={t.filter.format}
                      value={active.kind}
                      options={[
                        { value: "", label: t.filter.allFormats },
                        ...(Object.entries(t.kinds) as [Kind, string][]).map(([id, text]) => ({
                          value: id,
                          label: text,
                        })),
                      ]}
                      onChange={(next) => change({ kind: next })}
                    />
                    <SelectField
                      name="sitting"
                      label={t.saved.filterDuration}
                      value={active.sitting}
                      options={[
                        { value: "", label: t.saved.filterAny },
                        ...(Object.entries(t.sittings) as [Sitting, string][]).map(
                          ([id, text]) => ({
                            value: id,
                            label: text,
                          }),
                        ),
                      ]}
                      onChange={(next) => change({ sitting: next })}
                    />
                  </FilterDisclosure>
                </div>
              </form>
              <div className="row results">
                {/* biome-ignore lint/a11y/useSemanticElements: the contract asks for an element with role status */}
                <span role="status">{t.results.count(shown.length)}</span>
                <button type="button" className="link" onClick={reset}>
                  {t.filters.reset}
                </button>
              </div>
            </div>
            <h2 className="sr">{t.results.heading}</h2>
          </Fold>
          <MovingPatch entries={shown} />
          <Fold open={!pending && wantOpen && shown.length === 0} className="fold-empty">
            <div className="empty wrap">
              <h2>{t.catalog.emptyTitle}</h2>
              <p>{t.catalog.emptyText}</p>
            </div>
          </Fold>
          <Fold open={!pending && !wantOpen} className="fold-empty">
            <div className="empty wrap">
              <h2>{t.saved.nothingSaved}</h2>
              <p>
                <PendingLink className="link" href={localPath(lang, "/catalog")}>
                  {t.nav.toCatalog}
                </PendingLink>
              </p>
            </div>
          </Fold>
          <MarkSection id="on-heading" title={t.mark.listening} entries={on} open={on.length > 0} />
          <MarkSection
            id="done-heading"
            title={t.mark.done}
            entries={done}
            open={done.length > 0}
          />
          <MarkSection id="no-heading" title={t.mark.notForMe} entries={no} open={no.length > 0} />
        </>
      ) : failed ? (
        errorBlock
      ) : slow ? (
        <div className="empty wrap saved-message">
          {/* biome-ignore lint/a11y/useSemanticElements: the contract asks for an element with role status */}
          <p role="status">{t.saved.loading}</p>
        </div>
      ) : null}
      {failed && hasLoaded ? errorBlock : null}
      <ShelfPanel />
    </>
  );
}
