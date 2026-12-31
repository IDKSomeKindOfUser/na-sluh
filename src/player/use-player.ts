import { useRef, useSyncExternalStore } from "react";
import { getServerState, getState, subscribe } from "./player";
import type { PlayerState } from "./state";

/**
 * A part of the player's state. The component draws again only when this part changes,
 * so `pick` must return a plain value or an object the state already holds.
 */
export function usePlayer<T>(pick: (state: PlayerState) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => pick(getState()),
    () => pick(getServerState()),
  );
}

/**
 * The same for what the player on the screen shows. While it leaves, the state is already
 * empty, so it keeps the last part it had.
 */
export function useShown<T>(pick: (state: PlayerState) => T): T {
  const value = usePlayer(pick);
  const off = usePlayer((state) => state.status === "off");
  const kept = useRef(value);
  if (!off) kept.current = value;
  return kept.current;
}
