"use client";

import { setMark } from "@/marks/marks";
import { updateShelf, useShelf } from "@/marks/use-shelf";
import { BookmarkIcon, DoneIcon } from "./icons";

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
          {mark === "want" ? "Отложено" : "Отложить"}
        </button>
        <button
          type="button"
          className="link"
          aria-pressed={mark === "done"}
          onClick={() => toggle("done")}
        >
          <DoneIcon />
          Дослушано
        </button>
      </div>
      {state !== null && !state.saved ? (
        <p className="mark-alert" role="alert">
          Браузер не даёт сохранять отметки. Они пропадут после закрытия вкладки.
        </p>
      ) : null}
    </>
  );
}
