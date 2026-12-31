"use client";

import type { CSSProperties } from "react";
import { useEffect } from "react";
import { DEFAULT_COLOR, inkFor } from "@/home/format";
import { useTexts } from "@/i18n/client";

export function ErrorView({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const t = useTexts();
  useEffect(() => {
    document.documentElement.style.backgroundColor = DEFAULT_COLOR;
  }, []);

  return (
    <div
      className="page"
      style={{ "--bg": DEFAULT_COLOR, "--ink": inkFor(DEFAULT_COLOR) } as CSSProperties}
    >
      <main id="main" tabIndex={-1} className="wrap error">
        <h1>{t.error.heading}</h1>
        <button type="button" className="action" onClick={() => retry()}>
          <span className="cap">{t.error.reload}</span>
        </button>
      </main>
    </div>
  );
}
