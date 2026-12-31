import {
  emptyShelf,
  exportShelf,
  migrateLegacy,
  type OwnLink,
  parseShelf,
  type Shelf,
  type Status,
} from "./marks";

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

type ReadResult = { ok: true; value: string | null } | { ok: false };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseStored(raw: string | null): { shelf: Shelf; broken: string | null } {
  if (raw === null) return { shelf: emptyShelf(), broken: null };

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { shelf: emptyShelf(), broken: raw };
  }

  if (
    !isRecord(data) ||
    !Object.hasOwn(data, "marks") ||
    !isRecord(data.marks) ||
    !Object.hasOwn(data, "links") ||
    !Array.isArray(data.links) ||
    !Object.hasOwn(data, "pending") ||
    !isRecord(data.pending)
  ) {
    return { shelf: emptyShelf(), broken: raw };
  }

  return { shelf: parseShelf(raw), broken: null };
}

function sameStatuses(a: Record<string, string>, b: Record<string, string>): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => Object.hasOwn(b, key) && a[key] === b[key]);
}

function sameShelf(a: Shelf, b: Shelf): boolean {
  if (a.links.length !== b.links.length) return false;
  for (const [index, link] of a.links.entries()) {
    const other = b.links[index];
    if (other === undefined || link.url !== other.url || link.title !== other.title) return false;
  }
  return sameStatuses(a.marks, b.marks) && sameStatuses(a.pending, b.pending);
}

function mergeStatusMap(
  last: Record<string, Status>,
  local: Record<string, Status>,
  stored: Record<string, Status>,
): Record<string, Status> {
  const result = Object.create(null) as Record<string, Status>;
  const keys = new Set([...Object.keys(last), ...Object.keys(local), ...Object.keys(stored)]);
  for (const key of keys) {
    const lastValue = Object.hasOwn(last, key) ? last[key] : undefined;
    const localValue = Object.hasOwn(local, key) ? local[key] : undefined;
    let value: Status | undefined;
    if (localValue !== lastValue) value = localValue;
    else if (Object.hasOwn(stored, key)) value = stored[key];
    if (value !== undefined) result[key] = value;
  }
  return result;
}

function mergeLinkLists(last: OwnLink[], local: OwnLink[], stored: OwnLink[]): OwnLink[] {
  const lastByUrl = new Map(last.map((link) => [link.url, link]));
  const localByUrl = new Map(local.map((link) => [link.url, link]));
  const storedUrls = new Set(stored.map((link) => link.url));
  const result: OwnLink[] = [];
  const used = new Set<string>();

  for (const link of stored) {
    const localTitle = localByUrl.get(link.url)?.title;
    const lastTitle = lastByUrl.get(link.url)?.title;
    const title = localTitle !== lastTitle ? localTitle : link.title;
    if (title !== undefined) {
      result.push({ url: link.url, title });
      used.add(link.url);
    }
  }

  for (const link of local) {
    if (used.has(link.url) || storedUrls.has(link.url)) continue;
    const lastTitle = lastByUrl.get(link.url)?.title;
    if (lastTitle !== link.title) result.push({ url: link.url, title: link.title });
  }

  return result;
}

function mergeShelves(last: Shelf, local: Shelf, stored: Shelf): Shelf {
  return {
    marks: mergeStatusMap(last.marks, local.marks, stored.marks),
    links: mergeLinkLists(last.links, local.links, stored.links),
    pending: mergeStatusMap(last.pending, local.pending, stored.pending),
  };
}

export function createShelfStore(storage: StorageLike | null): ShelfStore {
  const listeners = new Set<() => void>();
  let writeBlocked = storage === null;
  let brokenPending: string | null = null;
  let migration: Promise<void> | null = null;
  let lastSynced: Shelf = emptyShelf();

  function readKey(key: string): ReadResult {
    if (storage === null) return { ok: false };
    try {
      return { ok: true, value: storage.getItem(key) };
    } catch {
      return { ok: false };
    }
  }

  function blockWrites(): boolean {
    writeBlocked = true;
    if (!state.saved) return false;
    state = { shelf: state.shelf, saved: false };
    return true;
  }

  function writeShelf(shelf: Shelf): boolean {
    if (storage === null || writeBlocked) return false;

    if (brokenPending !== null) {
      const existing = readKey(BROKEN_KEY);
      if (!existing.ok) {
        blockWrites();
        return false;
      }
      if (existing.value === null) {
        try {
          storage.setItem(BROKEN_KEY, brokenPending);
        } catch {
          return false;
        }
      }
    }

    try {
      storage.setItem(SHELF_KEY, exportShelf(shelf));
    } catch {
      return false;
    }
    lastSynced = shelf;
    brokenPending = null;
    return true;
  }

  function notify(): void {
    for (const listener of [...listeners]) listener();
  }

  function stopWrites(): void {
    if (blockWrites()) notify();
  }

  let state: ShelfState;
  if (storage === null) {
    state = { shelf: emptyShelf(), saved: false };
  } else {
    const read = readKey(SHELF_KEY);
    if (!read.ok) {
      writeBlocked = true;
      state = { shelf: emptyShelf(), saved: false };
    } else {
      const parsed = parseStored(read.value);
      if (parsed.broken !== null) brokenPending = parsed.broken;
      lastSynced = parsed.shelf;
      state = { shelf: parsed.shelf, saved: true };
    }
  }

  function refresh(): void {
    if (storage === null || writeBlocked || !state.saved) return;

    const read = readKey(SHELF_KEY);
    if (!read.ok) {
      stopWrites();
      return;
    }

    const parsed = parseStored(read.value);
    brokenPending = parsed.broken;
    lastSynced = parsed.shelf;
    if (sameShelf(state.shelf, parsed.shelf)) return;

    state = { shelf: parsed.shelf, saved: true };
    notify();
  }

  function update(change: (shelf: Shelf) => Shelf): void {
    let base = state.shelf;
    let canWrite = !writeBlocked;
    const wasSaved = state.saved;

    if (state.saved && !writeBlocked) {
      const read = readKey(SHELF_KEY);
      if (!read.ok) {
        blockWrites();
        canWrite = false;
      } else {
        const parsed = parseStored(read.value);
        base = parsed.shelf;
        lastSynced = base;
        brokenPending = parsed.broken;
      }
    } else if (!state.saved && !writeBlocked) {
      const read = readKey(SHELF_KEY);
      if (!read.ok) {
        blockWrites();
        canWrite = false;
      } else {
        const parsed = parseStored(read.value);
        base = mergeShelves(lastSynced, state.shelf, parsed.shelf);
        lastSynced = parsed.shelf;
        brokenPending = parsed.broken;
      }
    }

    const nextShelf = change(base);
    const unchanged = wasSaved && canWrite && nextShelf === base;
    const saved = unchanged ? true : canWrite ? writeShelf(nextShelf) : false;
    state = { shelf: nextShelf, saved };
    notify();
  }

  async function runMigration(loadSlugs: () => Promise<Record<string, string>>): Promise<void> {
    try {
      if (storage === null || writeBlocked) return;

      let baseShelf = state.shelf;
      if (state.saved) {
        const read = readKey(SHELF_KEY);
        if (!read.ok) {
          stopWrites();
          return;
        }
        const parsed = parseStored(read.value);
        baseShelf = parsed.shelf;
        lastSynced = baseShelf;
        brokenPending = parsed.broken;
      }

      const migratedRead = readKey(MIGRATED_KEY);
      if (!migratedRead.ok) {
        stopWrites();
        return;
      }
      let migrated = migratedRead.value !== null;

      let rawOld: string | null = null;
      if (!migrated) {
        const legacyRead = readKey(LEGACY_KEY);
        if (!legacyRead.ok) {
          stopWrites();
          return;
        }
        rawOld = legacyRead.value;
      }

      const pendingCount = Object.keys(baseShelf.pending).length;
      // Judged by the old data alone: its titles may already wait in pending.
      const hasOld = Object.keys(migrateLegacy(emptyShelf(), rawOld, {}).pending).length > 0;
      if (pendingCount === 0 && !hasOld) return;

      let slugByLegacyId: Record<string, string>;
      try {
        slugByLegacyId = await loadSlugs();
      } catch {
        return;
      }

      const migratedAfterRead = readKey(MIGRATED_KEY);
      if (!migratedAfterRead.ok) {
        stopWrites();
        return;
      }
      if (migratedAfterRead.value !== null) {
        migrated = true;
        rawOld = null;
      }

      let applyBase = state.shelf;
      if (state.saved) {
        const read = readKey(SHELF_KEY);
        if (!read.ok) {
          stopWrites();
          return;
        }
        const parsed = parseStored(read.value);
        applyBase = parsed.shelf;
        lastSynced = applyBase;
        brokenPending = parsed.broken;
      } else {
        const read = readKey(SHELF_KEY);
        if (!read.ok) {
          stopWrites();
          return;
        }
        const parsed = parseStored(read.value);
        applyBase = mergeShelves(lastSynced, state.shelf, parsed.shelf);
        lastSynced = parsed.shelf;
        brokenPending = parsed.broken;
      }

      const nextShelf = migrateLegacy(applyBase, rawOld, slugByLegacyId);
      const wasSaved = state.saved;
      const wroteShelf = writeShelf(nextShelf);
      const changed = !sameShelf(state.shelf, nextShelf);
      state = { shelf: nextShelf, saved: wroteShelf };
      if (changed || wasSaved !== wroteShelf) notify();

      if (wroteShelf && !migrated && hasOld) {
        try {
          storage.setItem(MIGRATED_KEY, "1");
        } catch {
          // The shelf is saved; the next run repeats the move without losing marks.
        }
      }
    } catch {
      // migrate never rejects
    }
  }

  function migrate(loadSlugs: () => Promise<Record<string, string>>): Promise<void> {
    if (migration !== null) return migration;
    let current: Promise<void>;
    current = runMigration(loadSlugs).finally(() => {
      if (migration === current) migration = null;
    });
    migration = current;
    return current;
  }

  return {
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    update,
    refresh,
    migrate,
  };
}
