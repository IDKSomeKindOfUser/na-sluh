"use client";

import { useLayoutEffect, useRef } from "react";
import { setMark } from "@/marks/marks";
import { updateShelf, useShelf } from "@/marks/use-shelf";
import { BookmarkIcon, DoneIcon } from "./icons";
import { prefersReducedMotion, QUICK_MS } from "./page-motion";

function MarkLabel({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const previous = useRef(text);

  useLayoutEffect(() => {
    if (previous.current === text) return;
    previous.current = text;
    if (prefersReducedMotion()) return;
    const element = ref.current;
    if (element === null) return;
    const animation = element.animate([{ opacity: 0.35 }, { opacity: 1 }], {
      duration: QUICK_MS,
      easing: "ease-out",
    });
    return () => animation.cancel();
  }, [text]);

  return (
    <span ref={ref} className="mark-label">
      {text}
    </span>
  );
}

export function MarkButtons({ slug }: { slug: string }) {
  const state = useShelf();
  const mark = state === null ? undefined : state.shelf.marks[slug];

  const toggle = (status: "want" | "done") => {
    updateShelf((shelf) => setMark(shelf, slug, shelf.marks[slug] === status ? null : status));
  };

  return (
    <>
      <div className="marks">
        <button
          type="button"
          className="link"
          aria-pressed={mark === "want"}
          onClick={() => toggle("want")}
        >
          <BookmarkIcon />
          <MarkLabel text={mark === "want" ? "Отложено" : "Отложить"} />
        </button>
        <button
          type="button"
          className="link"
          aria-pressed={mark === "done"}
          onClick={() => toggle("done")}
        >
          <DoneIcon />
          <MarkLabel text="Дослушано" />
        </button>
      </div>
      {state !== null && !state.saved ? (
        <p className="mark-alert late-in" role="alert">
          Браузер не даёт сохранять отметки. Они пропадут после закрытия вкладки.
        </p>
      ) : null}
    </>
  );
}
