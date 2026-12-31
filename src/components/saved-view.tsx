"use client";

import { useSearchParams } from "next/navigation";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { QUERY_LIMIT, SITTING_LABELS } from "@/catalog/filters";
import { KIND_LABELS } from "@/home/format";
import type { HomeEntry, Kind, Sitting } from "@/home/types";
import { useLang } from "@/i18n/client";
import { localPath } from "@/i18n/lang";
import { filterSaved, type SavedFilters } from "@/marks/filter";
import type { Status } from "@/marks/marks";
import { loadSavedEntries, savedEntry } from "@/marks/saved-entries";
import { useShelf } from "@/marks/use-shelf";
import { keepScreenStill } from "@/motion/still";
import { Fold } from "./fold";
import { SearchIcon } from "./icons";
import { MovingPatch } from "./moving-patch";
import { PendingLink } from "./pending-link";
import { SelectField } from "./select-field";
import { ShelfPanel } from "./shelf-panel";

const KINDS = Object.entries(KIND_LABELS) as [Kind, string][];
const SITTINGS = Object.entries(SITTING_LABELS) as [Sitting, string][];
const EMPTY_FILTERS: SavedFilters = { query: "", topic: "", kind: "", sitting: "" };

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
        <MovingPatch entries={entries} />
      </section>
    </Fold>
  );
}

export function SavedView() {
  const lang = useLang();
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
  const unknownRef = useRef(new Set<string>());

  const markedSlugs = state === null ? [] : Object.keys(state.shelf.marks);
  const missing = markedSlugs.filter(
    (slug) => savedEntry(slug) === undefined && !unknownRef.current.has(slug),
  );
  const marksKey = JSON.stringify(markedSlugs);
  const loading = missing.length > 0 && !failed;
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
    setFailed(false);
    setAttempt((value) => value + 1);
  };
  const showResults = !failed && !firstWaiting;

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
          <MovingPatch entries={shown} />
          <Fold open={!loading && wantOpen && shown.length === 0} className="fold-empty">
            <div className="empty wrap">
              <h2>Ничего не найдено</h2>
              <p>Измените запрос или сбросьте фильтры.</p>
            </div>
          </Fold>
          <Fold open={!loading && !wantOpen} className="fold-empty">
            <div className="empty wrap">
              <h2>Пока ничего не отложено</h2>
              <p>
                <PendingLink className="link" href={localPath(lang, "/catalog")}>
                  В каталог
                </PendingLink>
              </p>
            </div>
          </Fold>
          <MarkSection id="on-heading" title="Слушаю" entries={on} open={on.length > 0} />
          <MarkSection id="done-heading" title="Дослушано" entries={done} open={done.length > 0} />
          <MarkSection id="no-heading" title="Не зашло" entries={no} open={no.length > 0} />
        </>
      ) : failed ? (
        <div className="empty wrap saved-message">
          <h2>Не получилось загрузить записи</h2>
          <p>Отметки на месте. Проверьте интернет и попробуйте ещё раз.</p>
          <button type="button" className="action" onClick={retry}>
            <span className="cap">Попробовать ещё</span>
          </button>
        </div>
      ) : slow ? (
        <div className="empty wrap saved-message">
          {/* biome-ignore lint/a11y/useSemanticElements: the contract asks for an element with role status */}
          <p role="status">Загружаем…</p>
        </div>
      ) : null}
      <ShelfPanel />
    </>
  );
}
