import type { Database } from "@/db/client";
import type { Activity, HomeEntry, Kind, Sitting } from "@/home/types";
import type { CatalogFilters } from "./filters";

export interface CatalogPage {
  entries: HomeEntry[];
  /** How many records match, on all pages together. */
  total: number;
  /** The page actually returned, after clamping. */
  page: number;
  pages: number;
}

export interface TopicOption {
  id: string;
  name: string;
}

export interface EntryLink {
  url: string;
  /** The platform name. */
  source: string;
  paid: boolean;
  isSearch: boolean;
  narrator: string | null;
  durationMinutes: number | null;
}

export interface EntryDetail {
  id: number;
  slug: string;
  title: string;
  author: string;
  note: string | null;
  kind: Kind;
  /** The topic name, not its id. */
  topic: string;
  activities: Activity[];
  sitting: Sitting | null;
  ownerPick: boolean;
  cover: HomeEntry["cover"];
  color: string | null;
  /** Visible links only, main one first. Never empty. */
  links: EntryLink[];
}

export async function searchCatalog(
  _db: Database,
  _filters: CatalogFilters,
): Promise<CatalogPage> {
  throw new Error("not implemented");
}

export async function catalogTopics(
  _db: Database,
  _selected: string | null,
): Promise<TopicOption[]> {
  throw new Error("not implemented");
}

export async function entryBySlug(_db: Database, _slug: string): Promise<EntryDetail | null> {
  throw new Error("not implemented");
}

export function similarEntries(
  _base: Pick<EntryDetail, "slug" | "topic" | "kind" | "activities">,
  _all: HomeEntry[],
): HomeEntry[] {
  throw new Error("not implemented");
}
