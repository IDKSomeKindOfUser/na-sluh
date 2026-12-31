"use client";

import { useEffect } from "react";
import { pause } from "@/player/player";

const AKNIGA = 'a[href^="https://akniga.org/"]';

/**
 * akniga has no player to embed, so their page opens in a small window beside the site and
 * the next book goes into the same window. On a phone it is a tab. The link itself stays an
 * ordinary link: with a blocked window, a modifier key or no script it opens as before.
 */
export function AknigaWindow() {
  useEffect(() => {
    let player: Window | null = null;
    const open = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>(AKNIGA);
      if (link === null) return;
      if (player === null || player.closed) {
        player = window.open("", "", "popup,width=480,height=760");
        if (player === null) return;
        player.opener = null;
      }
      event.preventDefault();
      player.location.replace(link.href);
      player.focus();
      // Two voices at once help nobody.
      pause();
    };
    document.addEventListener("click", open);
    return () => document.removeEventListener("click", open);
  }, []);
  return null;
}
