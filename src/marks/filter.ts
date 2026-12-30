import { searchTerms } from "@/catalog/filters";
import type { HomeEntry } from "@/home/types";

/** Filters of the "Отложенное" page. An empty string means "any". */
export interface SavedFilters {
  query: string;
  /** The topic name. */
  topic: string;
  kind: string;
  sitting: string;
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/ё/g, "е");
}

export function filterSaved(entries: HomeEntry[], filters: SavedFilters): HomeEntry[] {
  const terms = searchTerms(filters.query);
  return entries.filter((entry) => {
    if (filters.topic !== "" && entry.topic !== filters.topic) return false;
    if (filters.kind !== "" && entry.kind !== filters.kind) return false;
    if (filters.sitting !== "" && entry.sitting !== filters.sitting) return false;
    if (terms.length === 0) return true;
    const title = normalize(entry.title);
    const author = normalize(entry.author);
    return terms.every((term) => title.includes(term) || author.includes(term));
  });
}
