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
      <main className="wrap error">
        <h1>Каталог сейчас не открывается. Обновите страницу чуть позже.</h1>
        <button type="button" className="action" onClick={() => retry()}>
          Обновить
        </button>
      </main>
    </div>
  );
}
