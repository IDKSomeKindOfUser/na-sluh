"use client";

import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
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
const SHELF_FULL_ALERT = "Полка заполнена. Уберите часть ссылок.";
const DUPLICATE_ALERT = "Такая ссылка уже есть";
const ADDRESS_ALERT_ID = "shelf-address-alert";

interface Notice {
  kind: "status" | "alert";
  text: string;
  source: "address" | "file" | "restore";
  /** Out of date but still takes its place, so the rows below do not move. */
  cleared?: boolean;
}

interface RemovedLink {
  link: OwnLink;
  /** Height of the removed row, so the rows below it stay where they are. */
  height: number;
}

interface RemovedRows {
  /** URLs in the order they were shown, placeholders included. */
  order: string[];
  removed: Map<string, RemovedLink>;
}

type FocusTarget = { kind: "undo"; url: string } | { kind: "row"; url: string };

type Row = { kind: "link"; link: OwnLink } | { kind: "removed"; url: string; entry: RemovedLink };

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
  const [removedRows, setRemovedRows] = useState<RemovedRows | null>(null);
  const [latestRemovedUrl, setLatestRemovedUrl] = useState<string | null>(null);
  const [restoredUrl, setRestoredUrl] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const loadSeq = useRef(0);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const undoButtonsRef = useRef(new Map<string, HTMLButtonElement>());
  const removeButtonsRef = useRef(new Map<string, HTMLButtonElement>());
  const links = state === null ? [] : state.shelf.links;

  useEffect(() => {
    if (focusTarget === null) return;
    if (focusTarget.kind === "undo") {
      undoButtonsRef.current.get(focusTarget.url)?.focus();
    } else {
      removeButtonsRef.current.get(focusTarget.url)?.focus();
    }
    setFocusTarget(null);
  }, [focusTarget]);

  if (state === null) return null;

  const addressAlert =
    notice !== null && !notice.cleared && notice.source === "address" && notice.kind === "alert";
  const liveByUrl = new Map(links.map((link) => [link.url, link]));
  const removedMap = removedRows?.removed ?? null;
  const rows: Row[] = [];
  const placed = new Set<string>();
  for (const url of removedRows?.order ?? links.map((link) => link.url)) {
    const link = liveByUrl.get(url);
    if (link !== undefined) {
      rows.push({ kind: "link", link });
      placed.add(url);
      continue;
    }
    const entry = removedMap?.get(url);
    if (entry !== undefined) {
      rows.push({ kind: "removed", url, entry });
      placed.add(url);
    }
  }
  for (const link of links) {
    if (!placed.has(link.url)) rows.push({ kind: "link", link });
  }
  const latestRemoved =
    latestRemovedUrl !== null && !liveByUrl.has(latestRemovedUrl)
      ? (removedMap?.get(latestRemovedUrl) ?? null)
      : null;
  const statusText = latestRemoved === null ? "" : `Ссылка убрана: ${latestRemoved.link.title}`;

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
      setRemovedRows(null);
      setLatestRemovedUrl(null);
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
        text: SHELF_FULL_ALERT,
        source: "address",
      });
      urlInputRef.current?.focus();
    } else {
      setNotice({ kind: "alert", text: DUPLICATE_ALERT, source: "address" });
      urlInputRef.current?.focus();
    }
  };

  const remove = (target: string) => {
    const link = links.find((item) => item.url === target);
    const row = removeButtonsRef.current.get(target)?.closest("li");
    const height = row?.getBoundingClientRect().height ?? 0;
    updateShelf((shelf) => removeLink(shelf, target));
    if (link === undefined) return;
    setRemovedRows((current) => {
      const order = current === null ? links.map((item) => item.url) : [...current.order];
      const known = new Set(order);
      for (const item of links) {
        if (!known.has(item.url)) {
          order.push(item.url);
          known.add(item.url);
        }
      }
      if (!known.has(link.url)) order.push(link.url);
      const removed = new Map(current?.removed ?? []);
      for (const url of [...removed.keys()]) {
        if (links.some((item) => item.url === url)) removed.delete(url);
      }
      removed.set(link.url, { link, height });
      return { order, removed };
    });
    setNotice((current) =>
      current?.text === DUPLICATE_ALERT || current?.text === SHELF_FULL_ALERT
        ? { ...current, cleared: true }
        : current,
    );
    setLatestRemovedUrl(link.url);
    setRestoredUrl(null);
    setFocusTarget({ kind: "undo", url: link.url });
  };

  const restore = (url: string) => {
    if (removedRows === null) return;
    const entry = removedRows.removed.get(url);
    if (entry === undefined) return;
    const { link } = entry;
    let index = 0;
    let found = false;
    for (const item of removedRows.order) {
      if (item === link.url) {
        found = true;
        break;
      }
      if (liveByUrl.has(item)) index += 1;
    }
    if (!found) index = links.length;

    let outcome: string = "ok";
    updateShelf((shelf) => {
      if (shelf.links.some((item) => item.url === link.url)) {
        outcome = "present";
        return shelf;
      }
      const next = restoreLink(shelf, link, index);
      if (next === shelf) {
        outcome = "full";
        return shelf;
      }
      return next;
    });

    if (outcome === "full") {
      setNotice({ kind: "alert", text: SHELF_FULL_ALERT, source: "restore" });
      return;
    }

    setRemovedRows((current) => {
      if (current === null) return null;
      const removed = new Map(current.removed);
      removed.delete(link.url);
      if (removed.size === 0) return null;
      return { order: current.order, removed };
    });
    setLatestRemovedUrl((current) => (current === link.url ? null : current));
    setNotice((current) => (current !== null && current.source === "restore" ? null : current));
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
          setRemovedRows(null);
          setLatestRemovedUrl(null);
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
              <span className="cap">Добавить</span>
            </button>
          </form>
          {!state.saved ? (
            <p className="shelf-message late-in" role="alert">
              {UNSAVED_ALERT}
            </p>
          ) : null}
          {notice !== null ? (
            <p
              key={notice.cleared ? `cleared:${notice.text}` : notice.text}
              id={notice.source === "address" ? ADDRESS_ALERT_ID : undefined}
              className="shelf-message late-in"
              role={notice.cleared ? undefined : notice.kind}
              style={notice.cleared ? { visibility: "hidden" } : undefined}
            >
              {notice.text}
            </p>
          ) : null}
          {rows.length > 0 ? (
            <ul className="shelf-list">
              {rows.map((row) =>
                row.kind === "link" ? (
                  <li
                    key={`link:${row.link.url}`}
                    className={restoredUrl === row.link.url ? "late-in" : undefined}
                  >
                    <div className="shelf-main">
                      <a
                        className="shelf-link"
                        href={row.link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {row.link.title}
                      </a>
                      <span className="shelf-url">{row.link.url}</span>
                    </div>
                    <button
                      type="button"
                      className="link"
                      aria-label={`Убрать «${row.link.title}»`}
                      ref={(node) => {
                        if (node === null) removeButtonsRef.current.delete(row.link.url);
                        else removeButtonsRef.current.set(row.link.url, node);
                      }}
                      onClick={() => remove(row.link.url)}
                    >
                      Убрать
                    </button>
                  </li>
                ) : (
                  <li
                    key={`removed:${row.url}`}
                    className="late-in"
                    style={{ minHeight: row.entry.height }}
                  >
                    <span>Ссылка убрана.</span>
                    <button
                      type="button"
                      className="link"
                      aria-label={`Вернуть «${row.entry.link.title}»`}
                      ref={(node) => {
                        if (node === null) undoButtonsRef.current.delete(row.url);
                        else undoButtonsRef.current.set(row.url, node);
                      }}
                      onClick={() => restore(row.url)}
                    >
                      Вернуть
                    </button>
                  </li>
                ),
              )}
            </ul>
          ) : null}
          {/* biome-ignore lint/a11y/useSemanticElements: a status next to the list keeps the list intact */}
          <span className="sr" role="status">
            {statusText}
          </span>
        </div>
      </section>
      <section className="more file-box" aria-labelledby="file-heading">
        <div className="section-head wrap">
          <h2 id="file-heading">Файл с отметками</h2>
        </div>
        <div className="wrap">
          <div className="file-actions">
            <button type="button" className="action" onClick={download}>
              <span className="cap">
                Скачать файл
                <span className="tape" aria-hidden="true" />
                <svg className="check-icon" aria-hidden="true" viewBox="0 0 24 24">
                  <path className="check" d="m5 12 5 5 9-11" />
                </svg>
              </span>
            </button>
            <label className="action file-button">
              <span className="cap">Загрузить из файла</span>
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
