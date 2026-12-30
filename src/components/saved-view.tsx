"use client";

import { type FormEvent, type ReactNode, useState } from "react";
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

function DoneList({ entries }: { entries: HomeEntry[] }) {
  return (
    <section className="more late-in" aria-labelledby="done-heading">
      <div className="section-head wrap">
        <h2 id="done-heading">Дослушано</h2>
      </div>
      <RecordPatch entries={entries} className="late-in" />
    </section>
  );
}

export function SavedView({ entries }: { entries: HomeEntry[] }) {
  const state = useShelf();
  const [fields, setFields] = useState<SavedFilters>(EMPTY_FILTERS);

  if (state === null) return null;

  const marks = state.shelf.marks;
  const bySlug = new Map(entries.map((entry) => [entry.slug, entry]));
  const want: HomeEntry[] = [];
  const done: HomeEntry[] = [];
  for (const slug of Object.keys(marks).reverse()) {
    const entry = bySlug.get(slug);
    if (entry === undefined) continue;
    const status: Status | undefined = marks[slug];
    if (status === "want") want.push(entry);
    else if (status === "done") done.push(entry);
  }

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
        {done.length > 0 ? <DoneList entries={done} /> : null}
      </>
    );
  } else {
    const topics = Array.from(new Set(want.map((entry) => entry.topic))).sort((a, b) =>
      a.localeCompare(b, "ru"),
    );
    const shown = filterSaved(want, fields);

    const change = (patch: Partial<SavedFilters>) => {
      setFields((current) => ({ ...current, ...patch }));
    };
    const reset = () => setFields(EMPTY_FILTERS);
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
                    value={fields.query}
                    onChange={(event) => change({ query: event.target.value })}
                  />
                  <SearchIcon />
                </span>
              </label>
              <label>
                Тема
                <span className="field">
                  <select
                    name="topic"
                    value={fields.topic}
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
                    value={fields.kind}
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
                    value={fields.sitting}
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
        {done.length > 0 ? <DoneList entries={done} /> : null}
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
