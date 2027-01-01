/** Keeps the player volume in localStorage and tells the sound and the slider about changes. */

import { browserStorage, type PlayerStorage } from "./store";

const VOLUME_KEY = "na-sluh:volume:v1";

const listeners = new Set<() => void>();
let current: number | null = null;

/** Missing, broken or out-of-range values mean full volume. */
export function readVolume(storage: PlayerStorage): number {
  let raw: string | null;
  try {
    raw = storage.getItem(VOLUME_KEY);
  } catch {
    return 1;
  }
  if (raw === null || raw.trim() === "" || raw.trim() !== raw) return 1;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 1) return 1;
  return value;
}

function load(): number {
  if (current === null) current = readVolume(browserStorage);
  return current;
}

export function getVolume(): number {
  return load();
}

export function setVolume(value: number): void {
  if (!Number.isFinite(value)) return;
  const next = Math.min(1, Math.max(0, value));
  if (next === load()) return;
  current = next;
  try {
    browserStorage.setItem(VOLUME_KEY, String(next));
  } catch {
    // Blocked storage: the volume stays in memory for this tab.
  }
  for (const listener of [...listeners]) listener();
}

export function subscribeVolume(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Some browsers, iOS Safari in particular, keep the volume to the phone buttons. */
export function canSetVolume(): boolean {
  try {
    if (typeof Audio === "undefined") return false;
    const probe = new Audio();
    probe.volume = 0.5;
    return probe.volume === 0.5;
  } catch {
    return false;
  }
}
