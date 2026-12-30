"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

/** After a move to another page the keyboard focus goes to its content, see DESIGN.md. */
export function FocusMain() {
  const pathname = usePathname();
  const previous = useRef(pathname);

  useEffect(() => {
    // Filters only change the query string, so they leave the focus where it is.
    if (previous.current === pathname) return;
    previous.current = pathname;
    const main = document.querySelector("main");
    if (main === null) return;
    main.tabIndex = -1;
    main.focus({ preventScroll: true });
  }, [pathname]);

  return null;
}
