"use client";

import type { CSSProperties } from "react";
import { useEffect } from "react";
import { DEFAULT_COLOR, inkFor } from "@/home/format";

export default function ErrorPage({
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    document.documentElement.style.backgroundColor = DEFAULT_COLOR;
  }, []);

  return (
    <div
      className="page"
      style={{ "--bg": DEFAULT_COLOR, "--ink": inkFor(DEFAULT_COLOR) } as CSSProperties}
    >
      <main id="main" tabIndex={-1} className="wrap error">
        <h1>Что-то пошло не так. Обновите страницу чуть позже.</h1>
        <button type="button" className="action" onClick={() => retry()}>
          <span className="cap">Обновить</span>
        </button>
      </main>
    </div>
  );
}
