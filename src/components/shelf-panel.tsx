"use client";

import { type ChangeEvent, type FormEvent, useRef, useState } from "react";
import {
  addLink,
  canAddLink,
  canRestore,
  emptyShelf,
  exportShelf,
  importShelf,
  MAX_FILE_BYTES,
  removeLink,
} from "@/marks/marks";
import { updateShelf, useShelf } from "@/marks/use-shelf";

const UNSAVED_ALERT = "Браузер не даёт сохранять отметки. Они пропадут после закрытия вкладки.";
const FILE_ERROR = "Файл не подошёл. Отметки не изменены.";

interface Notice {
  kind: "status" | "alert";
  text: string;
}

function applyImport(text: string): boolean {
  let applied = false;
  updateShelf((shelf) => {
    const result = importShelf(shelf, text);
    if (!result.ok) return shelf;
    if (!canRestore(result.shelf)) return shelf;
    applied = true;
    return result.shelf;
  });
  return applied;
}

export function ShelfPanel() {
  const state = useShelf();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const loadSeq = useRef(0);

  if (state === null) return null;

  const links = state.shelf.links;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    let outcome: string = "ok";
    updateShelf((shelf) => {
      const result = addLink(shelf, { url, title });
      if (!result.ok) {
        outcome = result.reason;
        return shelf;
      }
      if (!canAddLink(result.shelf)) {
        outcome = "full";
        return shelf;
      }
      return result.shelf;
    });

    if (outcome === "ok") {
      setUrl("");
      setTitle("");
      setNotice(null);
    } else if (outcome === "url") {
      setNotice({ kind: "alert", text: "Нужен адрес, начинающийся с http:// или https://" });
    } else if (outcome === "full") {
      setNotice({ kind: "alert", text: "Полка заполнена. Уберите часть ссылок." });
    } else {
      setNotice({ kind: "alert", text: "Такая ссылка уже есть" });
    }
  };

  const remove = (target: string) => {
    updateShelf((shelf) => removeLink(shelf, target));
    setNotice(null);
  };

  const download = () => {
    const blob = new Blob([exportShelf(state.shelf)], { type: "application/json" });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = "na-sluh-otmetki.json";
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(objectUrl);
  };

  const loadFile = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (file === undefined) return;

    const seq = ++loadSeq.current;
    if (file.size > MAX_FILE_BYTES) {
      setNotice({ kind: "alert", text: FILE_ERROR });
      return;
    }

    void file.text().then(
      (text) => {
        if (loadSeq.current !== seq) return;
        if (!importShelf(emptyShelf(), text).ok) {
          setNotice({ kind: "alert", text: FILE_ERROR });
          return;
        }
        if (applyImport(text)) {
          setNotice({ kind: "status", text: "Отметки из файла добавлены." });
        } else {
          setNotice({ kind: "alert", text: FILE_ERROR });
        }
      },
      () => {
        if (loadSeq.current !== seq) return;
        setNotice({ kind: "alert", text: FILE_ERROR });
      },
    );
  };

  return (
    <>
      <section className="more shelf" aria-labelledby="shelf-heading">
        <div className="section-head wrap">
          <h2 id="shelf-heading">Моя полка</h2>
        </div>
        <div className="wrap">
          <p className="shelf-note">
            Свои ссылки на то, что слушаете. Они хранятся только в этом браузере.
          </p>
          <form className="shelf-form" onSubmit={submit} noValidate>
            <label>
              Адрес
              <span className="field">
                <input
                  type="text"
                  name="url"
                  inputMode="url"
                  autoComplete="url"
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                />
              </span>
            </label>
            <label>
              Название
              <span className="field">
                <input
                  type="text"
                  name="title"
                  placeholder="Необязательно"
                  maxLength={200}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </span>
            </label>
            <button type="submit" className="action">
              Добавить
            </button>
          </form>
          {!state.saved ? (
            <p className="shelf-message late-in" role="alert">
              {UNSAVED_ALERT}
            </p>
          ) : null}
          {notice !== null ? (
            <p key={notice.text} className="shelf-message late-in" role={notice.kind}>
              {notice.text}
            </p>
          ) : null}
          {links.length > 0 ? (
            <ul className="shelf-list">
              {links.map((link) => (
                <li key={link.url}>
                  <div className="shelf-main">
                    <a
                      className="shelf-link"
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {link.title}
                    </a>
                    <span className="shelf-url">{link.url}</span>
                  </div>
                  <button
                    type="button"
                    className="link"
                    aria-label={`Убрать «${link.title}»`}
                    onClick={() => remove(link.url)}
                  >
                    Убрать
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </section>
      <section className="more file-box" aria-labelledby="file-heading">
        <div className="section-head wrap">
          <h2 id="file-heading">Файл с отметками</h2>
        </div>
        <div className="wrap">
          <div className="file-actions">
            <button type="button" className="action" onClick={download}>
              Скачать файл
            </button>
            <label className="action file-button">
              Загрузить из файла
              <input type="file" accept=".json,application/json" onChange={loadFile} />
            </label>
          </div>
        </div>
      </section>
    </>
  );
}
