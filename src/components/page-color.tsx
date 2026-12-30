"use client";

import { useLayoutEffect } from "react";
import { paintDocumentBackground } from "./page-motion";

/** Keeps the area behind the page in the same colour as the page itself. */
export function PageColor({ color }: { color: string }) {
  useLayoutEffect(() => {
    paintDocumentBackground(color);
  }, [color]);

  return null;
}
