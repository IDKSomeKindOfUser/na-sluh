"use client";

import { type ChangeEvent, type FormEvent, Fragment, useEffect, useRef, useState } from "react";
import {
  addLink,
  canAddLink,
  canRestore,
  emptyShelf,
  exportShelf,
  importShelf,
  MAX_FILE_BYTES,
  type OwnLink,
  removeLink,
  restoreLink,
} from "@/marks/marks";
import { updateShelf, useShelf } from "@/marks/use-shelf";

const UNSAVED_ALERT = "Браузер не даёт сохранять отметки. Они пропадут после закрытия вкладки.";
const FILE_ERROR = "Файл не подошёл. Отметки не изменены.";
const ADDRESS_ALERT_ID = "shelf-address-alert";

interface Notice {
  kind: "status" | "alert";
  text: string;
  source: "address" | "file";
}

interface RemovedLink {
  link: OwnLink;
  index: number;
  /** Height of the removed row, so the rows below it stay where they are. */
  height: number;
}

type FocusTarget = { kind: "undo" } | { kind: "row"; url: string };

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
  const [removed, setRemoved] = useState<RemovedLink | null>(null);
  const [restoredUrl, setRestoredUrl] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const loadSeq = useRef(0);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const undoButtonRef = useRef<HTMLButtonElement>(null);
  const removeButtonsRef = useRef(new Map<string, HTMLButtonElement>());
  const links = state === null ? [] : state.shelf.links;

  useEffect(() => {
    if (focusTarget === null) return;
    if (focusTarget.kind === "undo") {
      undoButtonRef.current?.focus();
    } else {
      removeButtonsRef.current.get(focusTarget.url)?.focus();
    }
    setFocusTarget(null);
  }, [focusTarget]);

  if (state === null) return null;

  const addressAlert = notice !== null && notice.source === "address" && notice.kind === "alert";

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
      setRemoved(null);
    } else if (outcome === "url") {
      setNotice({
        kind: "alert",
        text: "Нужен адрес, начинающийся с http:// или https://",
        source: "address",
      });
      urlInputRef.current?.focus();
    } else if (outcome === "full") {
      setNotice({
        kind: "alert",
        text: "Полка заполнена. Уберите часть ссылок.",
        source: "address",
      });
      urlInputRef.current?.focus();
    } else {
      setNotice({ kind: "alert", text: "Такая ссылка уже есть", source: "address" });
      urlInputRef.current?.focus();
    }
  };

  const remove = (target: string) => {
    const index = links.findIndex((link) => link.url === target);
    const link = links[index];
    const row = removeButtonsRef.current.get(target)?.closest("li");
    const height = row?.getBoundingClientRect().height ?? 0;
    updateShelf((shelf) => removeLink(shelf, target));
    setNotice(null);
    if (link === undefined) return;
    setRemoved({ link, index, height });
    setRestoredUrl(null);
    setFocusTarget({ kind: "undo" });
  };

  const restore = () => {
    if (removed === null) return;
    const { link, index } = removed;
    updateShelf((shelf) => restoreLink(shelf, link, index));
    setRemoved(null);
    setRestoredUrl(link.url);
    setFocusTarget({ kind: "row", url: link.url });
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
    setRemoved(null);

    const seq = ++loadSeq.current;
    if (file.size > MAX_FILE_BYTES) {
      setNotice({ kind: "alert", text: FILE_ERROR, source: "file" });
      return;
    }

    void file.text().then(
      (text) => {
        if (loadSeq.current !== seq) return;
        if (!importShelf(emptyShelf(), text).ok) {
          setNotice({ kind: "alert", text: FILE_ERROR, source: "file" });
          return;
        }
        if (applyImport(text)) {
          setNotice({ kind: "status", text: "Отметки из файла добавлены.", source: "file" });
        } else {
          setNotice({ kind: "alert", text: FILE_ERROR, source: "file" });
        }
      },
      () => {
        if (loadSeq.current !== seq) return;
        setNotice({ kind: "alert", text: FILE_ERROR, source: "file" });
      },
    );
  };

  const undoRow = (
    <li className="late-in" style={{ minHeight: removed?.height }}>
      {/* biome-ignore lint/a11y/useSemanticElements: a status inside the row keeps the list intact */}
      <span role="status">Ссылка убрана.</span>
      <button type="button" className="link" ref={undoButtonRef} onClick={restore}>
        Вернуть
      </button>
    </li>
  );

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
                  ref={urlInputRef}
                  type="url"
                  name="url"
                  inputMode="url"
                  autoComplete="off"
                  value={url}
                  aria-invalid={addressAlert ? "true" : undefined}
                  aria-describedby={addressAlert ? ADDRESS_ALERT_ID : undefined}
                  onChange={(event) => {
                    setUrl(event.target.value);
                    if (notice !== null && notice.source === "address") setNotice(null);
                  }}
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
                  autoComplete="off"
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
            <p
              key={notice.text}
              id={notice.source === "address" ? ADDRESS_ALERT_ID : undefined}
              className="shelf-message late-in"
              role={notice.kind}
            >
              {notice.text}
            </p>
          ) : null}
          {links.length > 0 || removed !== null ? (
            <ul className="shelf-list">
              {links.map((link, index) => (
                <Fragment key={link.url}>
                  {removed !== null && removed.index === index ? undoRow : null}
                  <li className={restoredUrl === link.url ? "late-in" : undefined}>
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
                      ref={(node) => {
                        if (node === null) removeButtonsRef.current.delete(link.url);
                        else removeButtonsRef.current.set(link.url, node);
                      }}
                      onClick={() => remove(link.url)}
                    >
                      Убрать
                    </button>
                  </li>
                </Fragment>
              ))}
              {removed !== null && removed.index >= links.length ? undoRow : null}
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
              <input
                type="file"
                accept=".json,application/json"
                aria-describedby="file-hint"
                onChange={loadFile}
              />
            </label>
          </div>
          <p className="shelf-note" id="file-hint">
            Подходит файл .json, скачанный с этого сайта, до 1 МБ.
          </p>
        </div>
      </section>
    </>
  );
}
