import type { CatalogFilters } from "./filters";

/** True when the visitor narrowed the catalogue: search, topic, kind, sitting time or playable here. */
export function isFilteredCatalog(filters: CatalogFilters): boolean {
  return (
    filters.query !== "" ||
    filters.topic !== null ||
    filters.kind !== null ||
    filters.sitting !== null ||
    filters.here === true
  );
}
