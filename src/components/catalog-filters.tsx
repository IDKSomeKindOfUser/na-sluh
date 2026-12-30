"use client";

import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { type CatalogFilters, catalogHref, QUERY_LIMIT, SITTING_LABELS } from "@/catalog/filters";
import type { TopicOption } from "@/catalog/queries";
import { KIND_LABELS } from "@/home/format";
import type { Kind, Sitting } from "@/home/types";
import { useCatalogPending } from "./catalog-pending";
import { DownIcon, SearchIcon } from "./icons";
import { PendingLink } from "./pending-link";

const KINDS = Object.entries(KIND_LABELS) as [Kind, string][];
const SITTINGS = Object.entries(SITTING_LABELS) as [Sitting, string][];
const DEBOUNCE_MS = 300;

interface Fields {
  query: string;
  topic: string;
  kind: Kind | "";
  sitting: Sitting | "";
}

interface CatalogFiltersProps {
  filters: CatalogFilters;
  topics: TopicOption[];
  total: number;
}

function fieldsFrom(filters: CatalogFilters): Fields {
  return {
    query: filters.query,
    topic: filters.topic ?? "",
    kind: filters.kind ?? "",
    sitting: filters.sitting ?? "",
  };
}

function filtersFrom(fields: Fields): CatalogFilters {
  return {
    query: fields.query.trim().replace(/\s+/g, " "),
    topic: fields.topic === "" ? null : fields.topic,
    kind: fields.kind === "" ? null : fields.kind,
    sitting: fields.sitting === "" ? null : fields.sitting,
    page: 1,
  };
}

export function CatalogControls({ filters, topics, total }: CatalogFiltersProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const setCatalogPending = useCatalogPending()?.setPending;
  const [fields, setFields] = useState<Fields>(() => fieldsFrom(filters));
  const fieldsRef = useRef(fields);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ownHrefsRef = useRef<Set<string>>(new Set());
  const latestHrefRef = useRef<string | null>(catalogHref(filters));

  const serverHref = catalogHref(filters);
  const serverQuery = filters.query;
  const serverTopic = filters.topic ?? "";
  const serverKind = filters.kind ?? "";
  const serverSitting = filters.sitting ?? "";

  const show = useCallback((next: Fields) => {
    fieldsRef.current = next;
    setFields(next);
  }, []);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // The address is the truth. Our own replace calls arrive with a field value that may
  // already be ahead (the visitor went on typing), so those echoes do not touch the fields.
  useEffect(() => {
    const own = ownHrefsRef.current;
    if (own.has(serverHref)) {
      own.delete(serverHref);
      if (serverHref === latestHrefRef.current) {
        own.clear();
        latestHrefRef.current = serverHref;
      }
      return;
    }
    if (serverHref === latestHrefRef.current) {
      own.clear();
      return;
    }
    own.clear();
    latestHrefRef.current = serverHref;
    stopTimer();
    show({
      query: serverQuery,
      topic: serverTopic,
      kind: serverKind,
      sitting: serverSitting,
    });
  }, [serverHref, serverQuery, serverTopic, serverKind, serverSitting, show, stopTimer]);

  useEffect(() => stopTimer, [stopTimer]);

  useLayoutEffect(() => {
    setCatalogPending?.(isPending);
  }, [isPending, setCatalogPending]);

  const applyNow = useCallback(
    (next: Fields) => {
      stopTimer();
      const href = catalogHref(filtersFrom(next));
      if (href === latestHrefRef.current) return;
      ownHrefsRef.current.add(href);
      latestHrefRef.current = href;
      startTransition(() => {
        router.replace(href, { scroll: false });
      });
    },
    [router, stopTimer],
  );

  const changeQuery = (value: string) => {
    const next = { ...fieldsRef.current, query: value };
    show(next);
    stopTimer();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      applyNow(fieldsRef.current);
    }, DEBOUNCE_MS);
  };

  const changeSelect = (change: Partial<Pick<Fields, "topic" | "kind" | "sitting">>) => {
    const next = { ...fieldsRef.current, ...change };
    show(next);
    applyNow(next);
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    applyNow(fieldsRef.current);
  };

  const reset = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    stopTimer();
    show({ query: "", topic: "", kind: "", sitting: "" });
    if (latestHrefRef.current !== "/catalog") {
      ownHrefsRef.current.add("/catalog");
      latestHrefRef.current = "/catalog";
      startTransition(() => {
        router.push("/catalog", { scroll: false });
      });
    }
  };

  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: the catalogue contract asks for a form with role search */}
      <form role="search" action="/catalog" method="get" onSubmit={submit}>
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
                value={fields.query}
                onChange={(event) => changeQuery(event.target.value)}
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
                onChange={(event) => changeSelect({ topic: event.target.value })}
              >
                <option value="">Все темы</option>
                {topics.map((topic) => (
                  <option key={topic.id} value={topic.id}>
                    {topic.name}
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
                onChange={(event) => changeSelect({ kind: event.target.value as Kind | "" })}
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
            Сколько времени
            <span className="field">
              <select
                name="sitting"
                value={fields.sitting}
                onChange={(event) => changeSelect({ sitting: event.target.value as Sitting | "" })}
              >
                <option value="">Любое</option>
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
        <noscript>
          <button type="submit" className="action">
            Найти
          </button>
        </noscript>
      </form>
      <div
        className={isPending ? "row results is-pending" : "row results"}
        aria-busy={isPending ? "true" : undefined}
      >
        {/* biome-ignore lint/a11y/useSemanticElements: the contract asks for an element with role status */}
        <span role="status">Найдено · {total}</span>
        <PendingLink className="link" href="/catalog" onClick={reset}>
          Сбросить фильтры
        </PendingLink>
      </div>
    </>
  );
}
