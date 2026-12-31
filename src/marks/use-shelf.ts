"use client";

import { useSyncExternalStore } from "react";
import type { Shelf } from "./marks";
import { createShelfStore, type ShelfState, type ShelfStore, type StorageLike } from "./store";

let store: ShelfStore | null | undefined;
let migrationStarted = false;

function getStore(): ShelfStore | null {
  if (typeof window === "undefined") return null;
  if (store !== undefined) return store;

  let storage: StorageLike | null = null;
  try {
    storage = window.localStorage;
  } catch {
    storage = null;
  }
  store = createShelfStore(storage);
  return store;
}

async function loadSlugs(): Promise<Record<string, string>> {
  const response = await fetch("/api/legacy-ids");
  if (!response.ok) {
    throw new Error(`legacy ids: ${response.status}`);
  }
  return (await response.json()) as Record<string, string>;
}

function subscribe(listener: () => void): () => void {
  const current = getStore();
  if (current === null) return () => {};

  if (!migrationStarted) {
    migrationStarted = true;
    const loadForMigration = async (): Promise<Record<string, string>> => {
      try {
        return await loadSlugs();
      } catch (error) {
        migrationStarted = false;
        throw error;
      }
    };
    void current.migrate(loadForMigration).catch(() => {});
  }

  const unsubscribe = current.subscribe(listener);
  // Another tab may have written while nothing here was listening.
  current.refresh();
  const onStorage = () => current.refresh();
  window.addEventListener("storage", onStorage);
  return () => {
    unsubscribe();
    window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot(): ShelfState | null {
  return getStore()?.getState() ?? null;
}

function getServerSnapshot(): ShelfState | null {
  return null;
}

/** Marks of this browser tab; null on the server and before the storage was read. */
export function useShelf(): ShelfState | null {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/** Applies a change to the newest shelf of this tab. */
export function updateShelf(change: (shelf: Shelf) => Shelf): void {
  getStore()?.update(change);
}
