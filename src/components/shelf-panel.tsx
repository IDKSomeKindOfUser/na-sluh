"use client";

import {
  type ChangeEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useLang, useTexts } from "@/i18n/client";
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
import { reducedMotion } from "@/motion/engine";
import { OUT } from "@/motion/moves";
import { keepScreenStill } from "@/motion/still";
import { Fold, usePresenceList } from "./fold";
import { TitleName } from "./title-name";

const ADDRESS_ALERT_ID = "shelf-address-alert";
const REMOVE_MS = 355;
const RESTORE_MS = 480;
const MIN_RESTORE_MS = 180;

interface RestoreStart {
  transform: string;
  opacity: number;
  duration: number;
}

type NoticeKey = "fileError" | "full" | "duplicate" | "urlError" | "imported";

interface Notice {
  kind: "status" | "alert";
  /** The text is taken from the dictionary at render, so it follows the page language. */
  key: NoticeKey;
  source: "address" | "file" | "restore";
  /** Out of date but still takes its place, so the rows below do not move. */
  cleared?: boolean;
}

function hasCyrillic(value: string): boolean {
  return /[а-яё]/i.test(value);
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

function rowKey(row: Row): string {
  return row.kind === "link" ? row.link.url : row.url;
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

function translateXOf(transform: string): number {
  const matrix = /^matrix\(([^)]+)\)$/.exec(transform);
  if (matrix !== null) {
    const parts = (matrix[1] ?? "").split(",").map((part) => Number.parseFloat(part.trim()));
    if (parts.length === 6 && parts.every(Number.isFinite)) return parts[4] ?? 0;
  }
  const matrix3d = /^matrix3d\(([^)]+)\)$/.exec(transform);
  if (matrix3d !== null) {
    const parts = (matrix3d[1] ?? "").split(",").map((part) => Number.parseFloat(part.trim()));
    if (parts.length === 16 && parts.every(Number.isFinite)) return parts[12] ?? 0;
  }
  return 0;
}

interface ShelfRowProps {
  row: Row;
  removeRef: (url: string, node: HTMLButtonElement | null) => void;
  undoRef: (url: string, node: HTMLButtonElement | null) => void;
  takeRestoreStart: (url: string) => RestoreStart | null;
  onRemove: (url: string) => void;
  onRestore: (url: string) => void;
}

function ShelfRow({
  row,
  removeRef,
  undoRef,
  takeRestoreStart,
  onRemove,
  onRestore,
}: ShelfRowProps) {
  const t = useTexts();
  const lang = useLang();
  const rowRef = useRef<HTMLDivElement>(null);
  const previousKind = useRef(row.kind);

  // biome-ignore lint/correctness/useExhaustiveDependencies: only a change of row kind starts the animation
  useLayoutEffect(() => {
    const element = rowRef.current;
    const previous = previousKind.current;
    previousKind.current = row.kind;
    if (element === null || previous === row.kind || reducedMotion()) return;
    let animation: Animation;
    if (row.kind === "removed") {
      animation = element.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 220,
        delay: 120,
        easing: "ease-out",
        fill: "backwards",
      });
    } else {
      const start = takeRestoreStart(row.link.url);
      animation = element.animate(
        [
          { transform: start?.transform ?? "translateX(-100%)", opacity: start?.opacity ?? 0 },
          { transform: "translateX(0)", opacity: 1 },
        ],
        { duration: start?.duration ?? RESTORE_MS, easing: OUT, fill: "backwards" },
      );
    }
    return () => animation.cancel();
  }, [row.kind]);

  if (row.kind === "removed") {
    return (
      <div
        ref={rowRef}
        className="shelf-row"
        style={row.entry.height > 0 ? { minHeight: row.entry.height } : undefined}
      >
        <span>{t.shelf.removed}</span>
        <button
          key="undo"
          type="button"
          className="link"
          aria-label={lang === "ru" ? t.shelf.undoAria(row.entry.link.title) : undefined}
          ref={(node) => undoRef(row.url, node)}
          onClick={() => onRestore(row.url)}
        >
          {lang === "en" ? (
            <>
              <span className="sr">
                <TitleName
                  text={t.shelf.undoAria(row.entry.link.title)}
                  title={row.entry.link.title}
                  lang={lang}
                  occurrence="last"
                />
              </span>
              <span aria-hidden="true">{t.shelf.undo}</span>
            </>
          ) : (
            t.shelf.undo
          )}
        </button>
      </div>
    );
  }

  return (
    <div ref={rowRef} className="shelf-row">
      <div className="shelf-main">
        <a
          className="shelf-link"
          href={row.link.url}
          target="_blank"
          rel="noopener noreferrer"
          lang={lang === "en" && hasCyrillic(row.link.title) ? "ru" : undefined}
        >
          {row.link.title}
        </a>
        <span className="shelf-url">{row.link.url}</span>
      </div>
      <button
        key="remove"
        type="button"
        className="link"
        aria-label={lang === "ru" ? t.shelf.removeAria(row.link.title) : undefined}
        ref={(node) => removeRef(row.link.url, node)}
        onClick={() => onRemove(row.link.url)}
      >
        {lang === "en" ? (
          <>
            <span className="sr">
              <TitleName
                text={t.shelf.removeAria(row.link.title)}
                title={row.link.title}
                lang={lang}
                occurrence="last"
              />
            </span>
            <span aria-hidden="true">{t.shelf.remove}</span>
          </>
        ) : (
          t.shelf.remove
        )}
      </button>
    </div>
  );
}

export function ShelfPanel() {
  const lang = useLang();
  const t = useTexts();
  const state = useShelf();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [added, setAdded] = useState(false);
  const [removedRows, setRemovedRows] = useState<RemovedRows | null>(null);
  const [latestRemovedUrl, setLatestRemovedUrl] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const loadSeq = useRef(0);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const undoButtonsRef = useRef(new Map<string, HTMLButtonElement>());
  const removeButtonsRef = useRef(new Map<string, HTMLButtonElement>());
  const restoreStartsRef = useRef(new Map<string, RestoreStart>());
  const takeRestoreStart = useCallback((url: string): RestoreStart | null => {
    const start = restoreStartsRef.current.get(url) ?? null;
    restoreStartsRef.current.delete(url);
    return start;
  }, []);
  const links = state === null ? [] : state.shelf.links;

  const liveByUrl = new Map(links.map((link) => [link.url, link]));
  const removedMap = removedRows?.removed ?? null;
  const rows: Row[] = [];
  const placed = new Set<string>();
  for (const itemUrl of removedRows?.order ?? links.map((link) => link.url)) {
    const link = liveByUrl.get(itemUrl);
    if (link !== undefined) {
      rows.push({ kind: "link", link });
      placed.add(itemUrl);
      continue;
    }
    const entry = removedMap?.get(itemUrl);
    if (entry !== undefined) {
      rows.push({ kind: "removed", url: itemUrl, entry });
      placed.add(itemUrl);
    }
  }
  for (const link of links) {
    if (!placed.has(link.url)) rows.push({ kind: "link", link });
  }
  const rowsByKey = new Map(rows.map((row) => [rowKey(row), row]));
  const { entries: rowEntries, dismiss: dismissRow } = usePresenceList(rows, rowKey);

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
  const latestRemoved =
    latestRemovedUrl !== null && !liveByUrl.has(latestRemovedUrl)
      ? (removedMap?.get(latestRemovedUrl) ?? null)
      : null;
  const noticeText: Record<NoticeKey, string> = {
    fileError: t.shelf.fileError,
    full: t.shelf.full,
    duplicate: t.shelf.duplicate,
    urlError: t.shelf.urlError,
    imported: t.shelf.imported,
  };
  const statusText =
    latestRemoved !== null
      ? t.shelf.removedStatus(latestRemoved.link.title)
      : added
        ? t.shelf.addedStatus
        : "";

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    keepScreenStill();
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
      setAdded(true);
    } else if (outcome === "url") {
      setAdded(false);
      setNotice({
        kind: "alert",
        key: "urlError",
        source: "address",
      });
      urlInputRef.current?.focus();
    } else if (outcome === "full") {
      setAdded(false);
      setNotice({
        kind: "alert",
        key: "full",
        source: "address",
      });
      urlInputRef.current?.focus();
    } else {
      setAdded(false);
      setNotice({ kind: "alert", key: "duplicate", source: "address" });
      urlInputRef.current?.focus();
    }
  };

  const remove = (target: string) => {
    keepScreenStill();
    const link = links.find((item) => item.url === target);
    const row = removeButtonsRef.current.get(target)?.closest("li");
    const height = row?.getBoundingClientRect().height ?? 0;
    if (row !== null && row !== undefined && !reducedMotion()) {
      const face = row.querySelector<HTMLElement>(".shelf-row:not(.shelf-ghost)");
      if (face !== null) {
        const ghost = face.cloneNode(true) as HTMLElement;
        ghost.classList.add("shelf-ghost");
        ghost.setAttribute("aria-hidden", "true");
        ghost.inert = true;
        for (const ink of ghost.querySelectorAll(".ink")) ink.remove();
        row.append(ghost);
        const animation = ghost.animate(
          [
            { transform: "none", opacity: 1 },
            { transform: "translateX(-100%)", opacity: 0 },
          ],
          { duration: REMOVE_MS, easing: OUT, fill: "forwards" },
        );
        animation.addEventListener("finish", () => ghost.remove());
      }
    }
    updateShelf((shelf) => removeLink(shelf, target));
    if (link === undefined) return;
    setAdded(false);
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
      for (const itemUrl of [...removed.keys()]) {
        if (links.some((item) => item.url === itemUrl)) removed.delete(itemUrl);
      }
      removed.set(link.url, { link, height });
      return { order, removed };
    });
    setNotice((current) =>
      current?.key === "duplicate" || current?.key === "full"
        ? { ...current, cleared: true }
        : current,
    );
    setLatestRemovedUrl(link.url);
    setFocusTarget({ kind: "undo", url: link.url });
  };

  const restore = (urlToRestore: string) => {
    if (removedRows === null) return;
    const entry = removedRows.removed.get(urlToRestore);
    if (entry === undefined) return;
    keepScreenStill();
    const ghost = undoButtonsRef.current
      .get(urlToRestore)
      ?.closest("li")
      ?.querySelector<HTMLElement>(".shelf-ghost");
    if (ghost !== null && ghost !== undefined) {
      const style = getComputedStyle(ghost);
      const progress = Math.min(
        1,
        Math.abs(translateXOf(style.transform)) / Math.max(1, ghost.offsetWidth),
      );
      const opacity = Number.parseFloat(style.opacity);
      restoreStartsRef.current.set(urlToRestore, {
        transform: style.transform,
        opacity: Number.isFinite(opacity) ? opacity : 0,
        duration: Math.max(MIN_RESTORE_MS, Math.round(RESTORE_MS * progress)),
      });
      ghost.remove();
    }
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
      restoreStartsRef.current.delete(urlToRestore);
      setNotice({ kind: "alert", key: "full", source: "restore" });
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
    setAdded(false);
    setFocusTarget({ kind: "row", url: link.url });
  };

  const download = () => {
    const blob = new Blob([exportShelf(state.shelf)], { type: "application/json" });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = t.shelf.downloadName;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  };

  const loadFile = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (file === undefined) return;

    const seq = ++loadSeq.current;
    setAdded(false);
    if (file.size > MAX_FILE_BYTES) {
      keepScreenStill();
      setNotice({ kind: "alert", key: "fileError", source: "file" });
      return;
    }

    void file.text().then(
      (text) => {
        if (loadSeq.current !== seq) return;
        keepScreenStill();
        if (!importShelf(emptyShelf(), text).ok) {
          setNotice({ kind: "alert", key: "fileError", source: "file" });
          return;
        }
        if (applyImport(text)) {
          setRemovedRows(null);
          setLatestRemovedUrl(null);
          setNotice({ kind: "status", key: "imported", source: "file" });
        } else {
          setNotice({ kind: "alert", key: "fileError", source: "file" });
        }
      },
      () => {
        if (loadSeq.current !== seq) return;
        keepScreenStill();
        setNotice({ kind: "alert", key: "fileError", source: "file" });
      },
    );
  };

  return (
    <>
      <section className="more shelf" aria-labelledby="shelf-heading">
        <div className="section-head wrap">
          <h2 id="shelf-heading">{t.shelf.heading}</h2>
        </div>
        <div className="wrap">
          <p className="shelf-note">{t.shelf.note}</p>
          <form className="shelf-form" onSubmit={submit} noValidate>
            <label>
              {t.shelf.address}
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
                    if (notice !== null && notice.source === "address") {
                      keepScreenStill();
                      setNotice(null);
                    }
                  }}
                />
              </span>
            </label>
            <label>
              {t.shelf.titleLabel}
              <span className="field">
                <input
                  type="text"
                  name="title"
                  placeholder={t.shelf.titlePlaceholder}
                  maxLength={200}
                  autoComplete="off"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </span>
            </label>
            <button type="submit" className="action">
              <span className="cap">{t.shelf.add}</span>
            </button>
          </form>
          <Fold className="fold-message" open={!state.saved} grow={false}>
            {!state.saved ? (
              <p className="shelf-message" role="alert">
                {t.mark.unsaved}
              </p>
            ) : null}
          </Fold>
          <Fold className="fold-message" open={notice !== null} grow={false}>
            {notice !== null ? (
              <p
                key={notice.cleared ? `cleared:${notice.key}` : notice.key}
                id={notice.source === "address" ? ADDRESS_ALERT_ID : undefined}
                className="shelf-message"
                role={notice.cleared ? undefined : notice.kind}
                style={notice.cleared ? { visibility: "hidden" } : undefined}
              >
                {noticeText[notice.key]}
              </p>
            ) : null}
          </Fold>
          {rowEntries.length > 0 ? (
            <ul className="shelf-list">
              {rowEntries.map((entry) => {
                const row = entry.leaving ? entry.item : (rowsByKey.get(entry.key) ?? entry.item);
                return (
                  <Fold
                    as="li"
                    key={entry.key}
                    open={!entry.leaving}
                    fresh={entry.fresh}
                    className="shelf-item"
                    onExited={() => dismissRow(entry.key)}
                  >
                    <ShelfRow
                      row={row}
                      removeRef={(linkUrl, node) => {
                        if (node === null) removeButtonsRef.current.delete(linkUrl);
                        else removeButtonsRef.current.set(linkUrl, node);
                      }}
                      undoRef={(linkUrl, node) => {
                        if (node === null) undoButtonsRef.current.delete(linkUrl);
                        else undoButtonsRef.current.set(linkUrl, node);
                      }}
                      takeRestoreStart={takeRestoreStart}
                      onRemove={remove}
                      onRestore={restore}
                    />
                  </Fold>
                );
              })}
            </ul>
          ) : null}
          {/* biome-ignore lint/a11y/useSemanticElements: a status next to the list keeps the list intact */}
          <span className="sr" role="status">
            {latestRemoved !== null ? (
              <TitleName
                text={statusText}
                title={latestRemoved.link.title}
                lang={lang}
                occurrence="last"
              />
            ) : added ? (
              statusText
            ) : null}
          </span>
        </div>
      </section>
      <section className="more file-box" aria-labelledby="file-heading">
        <div className="section-head wrap">
          <h2 id="file-heading">{t.shelf.fileHeading}</h2>
        </div>
        <div className="wrap">
          <div className="file-actions">
            <button type="button" className="action" onClick={download}>
              <span className="cap">
                {t.shelf.download}
                <span className="tape" aria-hidden="true" />
                <svg className="check-icon" aria-hidden="true" viewBox="0 0 24 24">
                  <path className="check" d="m5 12 5 5 9-11" />
                </svg>
              </span>
            </button>
            <label className="action file-button">
              <span className="cap">{t.shelf.upload}</span>
              <input
                type="file"
                accept=".json,application/json"
                aria-describedby="file-hint"
                onChange={loadFile}
              />
            </label>
          </div>
          <p className="shelf-note" id="file-hint">
            {t.shelf.fileHint}
          </p>
        </div>
      </section>
    </>
  );
}
