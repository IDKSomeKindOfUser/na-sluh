import type { Kind, Sitting } from "@/home/types";

export const PAGE_SIZE = 24;
/** A topic is offered in the filter once it has this many records. */
export const TOPIC_THRESHOLD = 10;
export const QUERY_LIMIT = 100;

export const SITTING_LABELS: Record<Sitting, string> = {
  short: "20–30 минут",
  hour: "45–90 минут",
  parts: "Кусками",
};

/** What the visitor chose in the catalogue. It lives in the page address. */
export interface CatalogFilters {
  query: string;
  /** A topic id. */
  topic: string | null;
  kind: Kind | null;
  sitting: Sitting | null;
  /** Starts at 1. */
  page: number;
}

export function parseFilters(
  _params: Record<string, string | string[] | undefined>,
): CatalogFilters {
  throw new Error("not implemented");
}

export function catalogHref(_filters: CatalogFilters): string {
  throw new Error("not implemented");
}

export function searchTerms(_query: string): string[] {
  throw new Error("not implemented");
}
