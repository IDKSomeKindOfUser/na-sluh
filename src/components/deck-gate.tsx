"use client";

import { lazy, Suspense, useEffect, useState } from "react";
import { usePlayer } from "@/player/use-player";

const load = () => import("./deck");
const Deck = lazy(load);

/** The player is not on the page until something plays, but its code is ready before the click. */
export function DeckGate() {
  const on = usePlayer((state) => state.status !== "off");
  const [needed, setNeeded] = useState(false);
  if (on && !needed) setNeeded(true);

  useEffect(() => {
    const timer = setTimeout(load, 2500);
    return () => clearTimeout(timer);
  }, []);

  return needed ? (
    <Suspense fallback={null}>
      <Deck />
    </Suspense>
  ) : null;
}
