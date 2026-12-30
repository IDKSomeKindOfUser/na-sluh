"use client";

import { useLayoutEffect } from "react";

/** Keeps the area behind the page in the same colour as the page itself. */
export function PageColor({ color }: { color: string }) {
  useLayoutEffect(() => {
    document.documentElement.style.backgroundColor = color;
  }, [color]);

  return null;
}
