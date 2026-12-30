"use client";

import { memo, useSyncExternalStore } from "react";
import type { Activity } from "@/home/types";
import { ActivityDrawing } from "./icons";

const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(callback: () => void): () => void {
  const query = window.matchMedia(REDUCE_QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

/** The face of an activity key. Its drawing and words do not change when the choice does. */
export const KeyCap = memo(function KeyCap({
  activity,
  name,
  short,
}: {
  activity: Activity;
  name: string;
  short: string;
}) {
  // The layer of colour exists to be opened by a circle. Without motion the face changes itself.
  const still = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(REDUCE_QUERY).matches,
    () => false,
  );
  return (
    <span className="cap">
      <ActivityDrawing activity={activity} />
      <span className="full">{name}</span>
      <span className="small">{short}</span>
      {still ? null : (
        <span className="flood" aria-hidden="true">
          <ActivityDrawing activity={activity} />
          <span className="full">{name}</span>
          <span className="small">{short}</span>
        </span>
      )}
    </span>
  );
});
