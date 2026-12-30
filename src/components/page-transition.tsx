import { type ReactNode, ViewTransition } from "react";

/** Wraps a whole page: on a link click the new page opens in a circle over the old one. */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter="page" exit="page" default="none">
      {children}
    </ViewTransition>
  );
}
