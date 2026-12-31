import { kindEnum, sittingEnum } from "@/db/schema";
import type { Kind, Sitting } from "@/home/types";
import { type Lang, localPath } from "@/i18n/lang";

export { SITTING_LABELS } from "./sitting-labels";

export const PAGE_SIZE = 24;
/** A topic is offered in the filter once it has this many records. */
export const TOPIC_THRESHOLD = 10;
export const QUERY_LIMIT = 100;

/** What the visitor chose in the catalogue. It lives in the page address. */
export interface CatalogFilters {
  query: string;
  /** A topic id. */
  topic: string | null;
  kind: Kind | null;
  sitting: Sitting | null;
  /** Only records that can be listened to on the site. */
  here?: boolean;
  /** Starts at 1. */
  page: number;
}

const TOPIC_PATTERN = /^[a-z0-9-]{1,50}$/;
const PAGE_PATTERN = /^[1-9][0-9]{0,3}$/;
const TERM_LIMIT = 8;

function singleValue(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function parseQuery(value: string | undefined): string {
  if (value === undefined) return "";
  return value.replace(/\s+/g, " ").trim().slice(0, QUERY_LIMIT).trim();
}

function parseTopic(value: string | undefined): string | null {
  if (value === undefined || !TOPIC_PATTERN.test(value)) return null;
  return value;
}

function parseKind(value: string | undefined): Kind | null {
  if (value === undefined) return null;
  return kindEnum.enumValues.find((kind) => kind === value) ?? null;
}

function parseSitting(value: string | undefined): Sitting | null {
  if (value === undefined) return null;
  return sittingEnum.enumValues.find((sitting) => sitting === value) ?? null;
}

function parsePage(value: string | undefined): number {
  if (value === undefined || !PAGE_PATTERN.test(value)) return 1;
  return Number(value);
}

export function parseFilters(
  params: Record<string, string | string[] | undefined>,
): CatalogFilters {
  return {
    query: parseQuery(singleValue(params.q)),
    topic: parseTopic(singleValue(params.topic)),
    kind: parseKind(singleValue(params.kind)),
    sitting: parseSitting(singleValue(params.sitting)),
    ...(singleValue(params.here) === "1" ? { here: true } : {}),
    page: parsePage(singleValue(params.page)),
  };
}

export function catalogHref(filters: CatalogFilters, lang: Lang = "ru"): string {
  const params = new URLSearchParams();
  if (filters.query !== "") params.set("q", filters.query);
  if (filters.topic !== null) params.set("topic", filters.topic);
  if (filters.kind !== null) params.set("kind", filters.kind);
  if (filters.sitting !== null) params.set("sitting", filters.sitting);
  if (filters.here === true) params.set("here", "1");
  if (filters.page !== 1) params.set("page", String(filters.page));
  const query = params.toString();
  return localPath(lang, query === "" ? "/catalog" : `/catalog?${query}`);
}

export function searchTerms(query: string): string[] {
  const normalized = query.toLowerCase().replace(/ё/g, "е");
  const words = normalized.match(/[\p{L}\p{N}%_\\]+/gu) ?? [];
  return words.slice(0, TERM_LIMIT);
}
