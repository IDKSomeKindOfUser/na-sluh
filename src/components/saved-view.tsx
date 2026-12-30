"use client";

import { useSearchParams } from "next/navigation";
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { QUERY_LIMIT, SITTING_LABELS } from "@/catalog/filters";
import { KIND_LABELS } from "@/home/format";
import type { HomeEntry, Kind, Sitting } from "@/home/types";
import { filterSaved, type SavedFilters } from "@/marks/filter";
import type { Status } from "@/marks/marks";
import { useShelf } from "@/marks/use-shelf";
import { DownIcon, SearchIcon } from "./icons";
import { PendingLink } from "./pending-link";
import { RecordPatch } from "./record-blocks";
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

function MarkSection({ id, title, entries }: { id: string; title: string; entries: HomeEntry[] }) {
  return (
    <section className="more late-in" aria-labelledby={id}>
      <div className="section-head wrap">
        <h2 id={id}>{title}</h2>
      </div>
      <RecordPatch entries={entries} className="late-in" />
    </section>
  );
}

export function SavedView({ entries }: { entries: HomeEntry[] }) {
  const state = useShelf();
  const searchParams = useSearchParams();
  const queryString = searchParams.toString();
  const [fields, setFields] = useState<SavedFilters>(() => filtersFromParams(queryString));
  const lastWrittenRef = useRef<string | null>(null);
  const ownWritesRef = useRef(new Set<string>());

  useEffect(() => {
    if (ownWritesRef.current.has(queryString)) {
      if (queryString === lastWrittenRef.current) {
        ownWritesRef.current.clear();
        lastWrittenRef.current = null;
      }
      return;
    }
    ownWritesRef.current.clear();
    lastWrittenRef.current = null;
    setFields(filtersFromParams(queryString));
  }, [queryString]);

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

  const oldSections = (
    <>
      {on.length > 0 ? <MarkSection id="on-heading" title="Слушаю" entries={on} /> : null}
      {done.length > 0 ? <MarkSection id="done-heading" title="Дослушано" entries={done} /> : null}
      {no.length > 0 ? <MarkSection id="no-heading" title="Не зашло" entries={no} /> : null}
    </>
  );

  let lists: ReactNode;
  if (want.length === 0) {
    lists = (
      <>
        <div className="empty wrap late-in">
          <h2>Пока ничего не отложено</h2>
          <p>
            <PendingLink className="link" href="/catalog">
              В каталог
            </PendingLink>
          </p>
        </div>
        {oldSections}
      </>
    );
  } else {
    const topics = Array.from(new Set(want.map((entry) => entry.topic))).sort((a, b) =>
      a.localeCompare(b, "ru"),
    );
    const active: SavedFilters = {
      ...fields,
      topic: topics.includes(fields.topic) ? fields.topic : "",
    };
    const shown = filterSaved(want, active);

    const write = (next: SavedFilters) => {
      const query = savedQuery(next);
      ownWritesRef.current.add(query);
      lastWrittenRef.current = query;
      window.history.replaceState(null, "", query === "" ? "/saved" : `/saved?${query}`);
    };
    const change = (patch: Partial<SavedFilters>) => {
      const next = { ...active, ...patch };
      setFields(next);
      write(next);
    };
    const reset = () => {
      setFields(EMPTY_FILTERS);
      write(EMPTY_FILTERS);
    };
    const submit = (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
    };

    lists = (
      <>
        <div className="wrap late-in">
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
              <label>
                Тема
                <span className="field">
                  <select
                    name="topic"
                    value={active.topic}
                    onChange={(event) => change({ topic: event.target.value })}
                  >
                    <option value="">Все темы</option>
                    {topics.map((topic) => (
                      <option key={topic} value={topic}>
                        {topic}
                      </option>
                    ))}
                  </select>
                  <DownIcon />
                </span>
              </label>
              <label>
                Формат
                <span className="field">
                  <select
                    name="kind"
                    value={active.kind}
                    onChange={(event) => change({ kind: event.target.value })}
                  >
                    <option value="">Все форматы</option>
                    {KINDS.map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <DownIcon />
                </span>
              </label>
              <label>
                Длительность
                <span className="field">
                  <select
                    name="sitting"
                    value={active.sitting}
                    onChange={(event) => change({ sitting: event.target.value })}
                  >
                    <option value="">Любая</option>
                    {SITTINGS.map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <DownIcon />
                </span>
              </label>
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
        {shown.length > 0 ? (
          <RecordPatch entries={shown} className="late-in" />
        ) : (
          <div className="empty wrap late-in">
            <h2>Ничего не найдено</h2>
            <p>Измените запрос или сбросьте фильтры.</p>
          </div>
        )}
        {oldSections}
      </>
    );
  }

  return (
    <>
      {lists}
      <ShelfPanel />
    </>
  );
}
