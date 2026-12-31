"use client";

import { useEffect, useState } from "react";
import { useTexts } from "@/i18n/client";
import { setMark } from "@/marks/marks";
import { updateShelf, useShelf } from "@/marks/use-shelf";
import { Fold } from "./fold";
import { BookmarkIcon, DoneIcon } from "./icons";

export function MarkButtons({ slug }: { slug: string }) {
  const t = useTexts();
  const state = useShelf();
  const mark = state === null ? undefined : state.shelf.marks[slug];
  const [live, setLive] = useState(false);

  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setLive(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);

  const toggle = (status: "want" | "done") => {
    updateShelf((shelf) => setMark(shelf, slug, shelf.marks[slug] === status ? null : status));
  };

  const want = mark === "want";
  const unsaved = state !== null && !state.saved;
  const offWord = `${t.mark.stem}${t.mark.off}`;
  const onWord = `${t.mark.stem}${t.mark.on}`;

  return (
    <>
      <div className={live ? "marks marks-live" : "marks"}>
        <button
          type="button"
          className="link mark-want"
          aria-pressed={want}
          aria-label={want ? onWord : offWord}
          onClick={() => toggle("want")}
        >
          <BookmarkIcon />
          <span className="mark-label">
            {t.mark.stem}
            <span className="drum">
              <span className="drum-word">{want ? t.mark.on : t.mark.off}</span>
              <span
                className="drum-ghost"
                aria-hidden="true"
                data-other={want ? t.mark.off : t.mark.on}
              />
            </span>
          </span>
        </button>
        <button
          type="button"
          className="link mark-done"
          aria-pressed={mark === "done"}
          onClick={() => toggle("done")}
        >
          <DoneIcon />
          <span className="mark-label">{t.mark.done}</span>
        </button>
      </div>
      <Fold className="fold-alert" open={unsaved} grow={false}>
        {unsaved ? (
          <p className="mark-alert" role="alert">
            {t.mark.unsaved}
          </p>
        ) : null}
      </Fold>
    </>
  );
}
