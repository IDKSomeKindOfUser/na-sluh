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
import { type CatalogFilters, catalogHref, QUERY_LIMIT } from "@/catalog/filters";
import type { TopicOption } from "@/catalog/queries";
import type { Kind, Sitting } from "@/home/types";
import { useLang, useTexts } from "@/i18n/client";
import { localPath } from "@/i18n/lang";
import { topicName } from "@/i18n/topics";
import { move, OUT } from "@/motion/moves";
import { useCatalogPending } from "./catalog-pending";
import { FilterDisclosure } from "./filter-disclosure";
import { PlayIcon, SearchIcon } from "./icons";
import { PendingLink } from "./pending-link";
import { SelectField } from "./select-field";

const DEBOUNCE_MS = 300;

interface Fields {
  query: string;
  topic: string;
  kind: Kind | "";
  sitting: Sitting | "";
  here: boolean;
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
    here: filters.here === true,
  };
}

function filtersFrom(fields: Fields): CatalogFilters {
  return {
    query: fields.query.trim().replace(/\s+/g, " "),
    topic: fields.topic === "" ? null : fields.topic,
    kind: fields.kind === "" ? null : fields.kind,
    sitting: fields.sitting === "" ? null : fields.sitting,
    ...(fields.here ? { here: true } : {}),
    page: 1,
  };
}

export function CatalogControls({ filters, topics, total }: CatalogFiltersProps) {
  const router = useRouter();
  const lang = useLang();
  const t = useTexts();
  const kinds = Object.entries(t.kinds) as [Kind, string][];
  const sittings = Object.entries(t.sittings) as [Sitting, string][];
  const resetLetters = Array.from(t.filters.reset, (letter, index) => ({
    key: `${index}:${letter}`,
    letter,
  }));
  const resetHref = localPath(lang, "/catalog");
  const [isPending, startTransition] = useTransition();
  const setCatalogPending = useCatalogPending()?.setPending;
  const [fields, setFields] = useState<Fields>(() => fieldsFrom(filters));
  const fieldsRef = useRef(fields);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ownHrefsRef = useRef<Set<string>>(new Set());
  const latestHrefRef = useRef<string | null>(catalogHref(filters, lang));

  const serverHref = catalogHref(filters, lang);
  const serverQuery = filters.query;
  const serverTopic = filters.topic ?? "";
  const serverKind = filters.kind ?? "";
  const serverSitting = filters.sitting ?? "";
  const serverHere = filters.here === true;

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
      here: serverHere,
    });
  }, [
    serverHref,
    serverQuery,
    serverTopic,
    serverKind,
    serverSitting,
    serverHere,
    show,
    stopTimer,
  ]);

  useEffect(() => stopTimer, [stopTimer]);

  useLayoutEffect(() => {
    setCatalogPending?.(isPending);
  }, [isPending, setCatalogPending]);

  const applyNow = useCallback(
    (next: Fields) => {
      stopTimer();
      const href = catalogHref(filtersFrom(next), lang);
      if (href === latestHrefRef.current) return;
      ownHrefsRef.current.add(href);
      latestHrefRef.current = href;
      startTransition(() => {
        router.replace(href, { scroll: false });
      });
    },
    [lang, router, stopTimer],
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

  const toggleHere = () => {
    const next = { ...fieldsRef.current, here: !fieldsRef.current.here };
    show(next);
    applyNow(next);
  };

  const reset = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    event.preventDefault();
    for (const label of event.currentTarget.querySelectorAll<HTMLElement>(".label")) {
      const letters = [...label.querySelectorAll<HTMLElement>(".letter")].reverse();
      letters.forEach((letter, index) => {
        move(letter, [{ transform: "none" }, { transform: "translateY(100%)" }], {
          duration: 420,
          easing: OUT,
          delay: 20 * index,
        });
      });
    }
    stopTimer();
    show({ query: "", topic: "", kind: "", sitting: "", here: false });
    if (latestHrefRef.current !== resetHref) {
      ownHrefsRef.current.add(resetHref);
      latestHrefRef.current = resetHref;
      startTransition(() => {
        router.push(resetHref, { scroll: false });
      });
    }
  };

  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: the catalogue contract asks for a form with role search */}
      <form role="search" action={resetHref} method="get" onSubmit={submit}>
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
                value={fields.query}
                onChange={(event) => changeQuery(event.target.value)}
              />
              <SearchIcon />
            </span>
          </label>
          <FilterDisclosure activeValues={[fields.topic, fields.kind, fields.sitting]}>
            <SelectField
              name="topic"
              label={t.filter.topic}
              value={fields.topic}
              options={[
                { value: "", label: t.filter.allTopics },
                ...topics.map((topic) => {
                  const name = topicName(lang, topic.name);
                  return { value: topic.id, label: name.text, lang: name.lang };
                }),
              ]}
              onChange={(next) => changeSelect({ topic: next })}
            />
            <SelectField
              name="kind"
              label={t.filter.format}
              value={fields.kind}
              options={[
                { value: "", label: t.filter.allFormats },
                ...kinds.map(([id, label]) => ({ value: id, label })),
              ]}
              onChange={(next) => changeSelect({ kind: next as Kind | "" })}
            />
            <SelectField
              name="sitting"
              label={t.filter.time}
              value={fields.sitting}
              options={[
                { value: "", label: t.filter.any },
                ...sittings.map(([id, label]) => ({ value: id, label })),
              ]}
              onChange={(next) => changeSelect({ sitting: next as Sitting | "" })}
            />
          </FilterDisclosure>
        </div>
        <noscript>
          <button type="submit" className="action">
            <span className="cap">{t.filters.submit}</span>
          </button>
        </noscript>
      </form>
      <div
        className={isPending ? "row results is-pending" : "row results"}
        aria-busy={isPending ? "true" : undefined}
      >
        <button
          type="button"
          className="toggle playable"
          aria-pressed={fields.here}
          onClick={toggleHere}
        >
          <span className="switch" aria-hidden="true">
            <span className="traveller">
              <span className="ball" />
            </span>
          </span>
          <PlayIcon />
          {t.filter.here}
        </button>
        {/* biome-ignore lint/a11y/useSemanticElements: the contract asks for an element with role status */}
        <span role="status">{t.results.count(total)}</span>
        <PendingLink
          className="link reset"
          href={resetHref}
          onClick={reset}
          aria-label={t.filters.reset}
        >
          <span className="label" aria-hidden="true">
            {resetLetters.map(({ key, letter }) => (
              <span key={key} className="letter" data-letter={letter}>
                {letter}
              </span>
            ))}
          </span>
        </PendingLink>
      </div>
    </>
  );
}
