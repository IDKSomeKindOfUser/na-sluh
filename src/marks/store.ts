import { emptyShelf, type Shelf } from "./marks";

/** The new storage key. It holds the same text as the export file. */
export const SHELF_KEY = "nasluh-shelf";
/** The old site: record title to status. It is read once and never changed. */
export const LEGACY_KEY = "nasluh-st";
/** Set after the old marks were moved in, so that a removed mark does not come back. */
export const MIGRATED_KEY = "nasluh-migrated";
/** A copy of a stored shelf that could not be read, made before it is overwritten. */
export const BROKEN_KEY = "nasluh-shelf-broken";

export type StorageLike = Pick<Storage, "getItem" | "setItem">;

export interface ShelfState {
  shelf: Shelf;
  /** False: the browser refused to save, the marks live until the tab is closed. */
  saved: boolean;
}

export interface ShelfStore {
  /** The same object until something changes. */
  getState(): ShelfState;
  subscribe(listener: () => void): () => void;
  /** Applies a change to the newest stored shelf and saves it. */
  update(change: (shelf: Shelf) => Shelf): void;
  /** Reads the storage again: another tab has changed it. */
  refresh(): void;
  /** Moves the old marks in. Calls loadSlugs only when there is something to move. Never rejects. */
  migrate(loadSlugs: () => Promise<Record<string, string>>): Promise<void>;
}

export function createShelfStore(_storage: StorageLike | null): ShelfStore {
  const state: ShelfState = { shelf: emptyShelf(), saved: true };
  return {
    getState: () => state,
    subscribe: () => () => {},
    update: () => {},
    refresh: () => {},
    migrate: async () => {},
  };
}
