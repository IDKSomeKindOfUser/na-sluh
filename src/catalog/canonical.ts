import type { CatalogFilters } from "./filters";

/** True when the visitor narrowed the catalogue: search, topic, kind or sitting time. */
export function isFilteredCatalog(filters: CatalogFilters): boolean {
  return (
    filters.query !== "" ||
    filters.topic !== null ||
    filters.kind !== null ||
    filters.sitting !== null
  );
}
