"use client";

import { useEffect, useState } from "react";
import { setMark } from "@/marks/marks";
import { updateShelf, useShelf } from "@/marks/use-shelf";
import { Fold } from "./fold";
import { BookmarkIcon, DoneIcon } from "./icons";

export function MarkButtons({ slug }: { slug: string }) {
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

  return (
    <>
      <div className={live ? "marks marks-live" : "marks"}>
        <button
          type="button"
          className="link mark-want"
          aria-pressed={want}
          aria-label={want ? "Отложено" : "Отложить"}
          onClick={() => toggle("want")}
        >
          <BookmarkIcon />
          <span className="mark-label">
            {"Отлож"}
            <span className="drum">
              <span className="drum-word">{want ? "ено" : "ить"}</span>
              <span className="drum-ghost" aria-hidden="true" data-other={want ? "ить" : "ено"} />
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
          <span className="mark-label">Дослушано</span>
        </button>
      </div>
      <Fold className="fold-alert" open={unsaved} grow={false}>
        {unsaved ? (
          <p className="mark-alert" role="alert">
            Браузер не даёт сохранять отметки. Они пропадут после закрытия вкладки.
          </p>
        ) : null}
      </Fold>
    </>
  );
}
