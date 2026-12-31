/** Keeps the player speed and listening positions in localStorage. */

import { SPEEDS } from "./state";

const PLAYER_KEY = "na-sluh:player:v1";

export interface PlayerStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** localStorage read inside the methods: a browser that blocks it throws only when used. */
export const browserStorage: PlayerStorage = {
  getItem: (key) => window.localStorage.getItem(key),
  setItem: (key, value) => window.localStorage.setItem(key, value),
};

export interface SavedPlayer {
  speed: number;
  positions: Record<string, { at: number; savedAt: number }>;
}

interface PositionRecord {
  at: number;
  savedAt: number;
}

const DEFAULT_SPEED = 1;
const MIN_POSITION = 10;
const FINISH_MARGIN = 30;
const FINISH_RATIO = 0.97;
const MAX_RECORDS = 200;
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function defaultPlayer(): SavedPlayer {
  return { speed: DEFAULT_SPEED, positions: {} };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSpeed(value: unknown): value is number {
  return typeof value === "number" && SPEEDS.includes(value);
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function parsePosition(value: unknown): PositionRecord | null {
  if (!isRecord(value)) return null;
  // Positions of recordings from the removed YouTube player are ignored.
  if (value.videoId !== undefined) return null;
  if (!isNonNegativeNumber(value.at) || !isNonNegativeNumber(value.savedAt)) return null;
  return { at: value.at, savedAt: value.savedAt };
}

function parsePositions(value: unknown): Record<string, PositionRecord> {
  const positions: Record<string, PositionRecord> = {};
  if (!isRecord(value)) return positions;
  for (const key of Object.keys(value)) {
    if (!/^\d+$/.test(key) || RESERVED_KEYS.has(key)) continue;
    const record = parsePosition(value[key]);
    if (record !== null) positions[key] = record;
  }
  return positions;
}

/** Broken or foreign text becomes safe defaults; good records next to bad ones survive. */
export function readPlayer(storage: PlayerStorage): SavedPlayer {
  let raw: string | null;
  try {
    raw = storage.getItem(PLAYER_KEY);
  } catch {
    return defaultPlayer();
  }
  if (raw === null) return defaultPlayer();

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return defaultPlayer();
  }
  if (!isRecord(data)) return defaultPlayer();

  return {
    speed: isSpeed(data.speed) ? data.speed : DEFAULT_SPEED,
    positions: parsePositions(data.positions),
  };
}

function isFinished(position: number, duration: number | null): boolean {
  if (duration === null) return false;
  return position >= duration - FINISH_MARGIN || position > duration * FINISH_RATIO;
}

function trimOldest(positions: Record<string, PositionRecord>): void {
  const keys = Object.keys(positions);
  if (keys.length <= MAX_RECORDS) return;
  const oldestFirst = keys.sort(
    (a, b) => (positions[a]?.savedAt ?? 0) - (positions[b]?.savedAt ?? 0),
  );
  for (const key of oldestFirst.slice(0, keys.length - MAX_RECORDS)) delete positions[key];
}

function writePlayer(storage: PlayerStorage, player: SavedPlayer): void {
  try {
    storage.setItem(PLAYER_KEY, JSON.stringify(player));
  } catch {
    // Quota or a blocked storage: the player keeps working without saved data.
  }
}

export function savePosition(
  storage: PlayerStorage,
  id: number,
  position: number,
  duration: number | null,
  now: number,
): void {
  const player = readPlayer(storage);
  const key = String(id);

  const keep =
    Number.isFinite(position) && position >= MIN_POSITION && !isFinished(position, duration);

  if (keep) {
    player.positions[key] = { at: position, savedAt: now };
    trimOldest(player.positions);
  } else {
    delete player.positions[key];
  }

  writePlayer(storage, player);
}

export function saveSpeed(storage: PlayerStorage, speed: number): void {
  const player = readPlayer(storage);
  player.speed = isSpeed(speed) ? speed : DEFAULT_SPEED;
  writePlayer(storage, player);
}

export function savedPosition(storage: PlayerStorage, id: number): number {
  const record = readPlayer(storage).positions[String(id)];
  return record?.at ?? 0;
}
