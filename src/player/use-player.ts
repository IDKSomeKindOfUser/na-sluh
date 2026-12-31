import { useSyncExternalStore } from "react";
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
