"use client";

import { lazy, Suspense, useEffect, useState } from "react";
import { usePlayer } from "@/player/use-player";

const loadDeck = () => import("./deck");
const Deck = lazy(loadDeck);

/** The player is not on the page until something plays, but its code is ready before the click. */
export function DeckGate() {
  const on = usePlayer((state) => state.status !== "off");
  const [neededDeck, setNeededDeck] = useState(false);
  if (on && !neededDeck) setNeededDeck(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadDeck().catch(() => {});
    }, 2500);
    return () => clearTimeout(timer);
  }, []);

  return neededDeck ? (
    <Suspense fallback={null}>
      <Deck />
    </Suspense>
  ) : null;
}
