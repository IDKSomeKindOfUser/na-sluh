import type { HomeEntry } from "@/home/types";

/** Filters of the "Отложенное" page. An empty string means "any". */
export interface SavedFilters {
  query: string;
  /** The topic name. */
  topic: string;
  kind: string;
  sitting: string;
}

export function filterSaved(_entries: HomeEntry[], _filters: SavedFilters): HomeEntry[] {
  return [];
}
