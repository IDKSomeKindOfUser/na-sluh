"use client";

import Link, { useLinkStatus } from "next/link";
import { type ComponentProps, useEffect, useState } from "react";
import { createPortal } from "react-dom";

const DELAY_MS = 150;

function PendingBar() {
  const { pending } = useLinkStatus();
  const [shown, setShown] = useState(false);
  const [color, setColor] = useState("#fff9e9");

  useEffect(() => {
    if (!pending) {
      setShown(false);
      return;
    }
    const timer = setTimeout(() => {
      const page = document.querySelector(".page");
      if (page !== null) setColor(getComputedStyle(page).color);
      setShown(true);
    }, DELAY_MS);
    return () => clearTimeout(timer);
  }, [pending]);

  if (!shown || typeof document === "undefined") return null;
  return createPortal(
    <span className="pending-bar" aria-hidden="true" style={{ color }} />,
    document.body,
  );
}

/** A Next link that shows a thin pending bar at the top when navigation takes over 150ms. */
export function PendingLink({ children, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link {...props}>
      {children}
      <PendingBar />
    </Link>
  );
}
