"use client";

import { lazy, Suspense, useEffect, useState } from "react";
import { currentTrack } from "@/player/state";
import { usePlayer } from "@/player/use-player";

const loadDeck = () => import("./deck");
const loadVideo = () => import("./video-deck");
const Deck = lazy(loadDeck);
const VideoDeck = lazy(loadVideo);

/** The player is not on the page until something plays, but its code is ready before the click. */
export function DeckGate() {
  const on = usePlayer((state) => state.status !== "off");
  const video = usePlayer(
    (state) => state.status !== "off" && currentTrack(state)?.videoId !== undefined,
  );
  const [neededDeck, setNeededDeck] = useState(false);
  const [neededVideo, setNeededVideo] = useState(false);
  if (on && !video && !neededDeck) setNeededDeck(true);
  if (video && !neededVideo) setNeededVideo(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadDeck().catch(() => {});
      void loadVideo().catch(() => {});
    }, 2500);
    return () => clearTimeout(timer);
  }, []);

  return (
    <>
      {neededDeck ? (
        <Suspense fallback={null}>
          <Deck />
        </Suspense>
      ) : null}
      {neededVideo ? (
        <Suspense fallback={null}>
          <VideoDeck />
        </Suspense>
      ) : null}
    </>
  );
}
