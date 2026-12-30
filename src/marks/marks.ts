export type Status = "want" | "on" | "done" | "no";

export interface OwnLink {
  url: string;
  title: string;
}

export interface Shelf {
  marks: Record<string, Status>;
  links: OwnLink[];
  pending: Record<string, Status>;
}

const MAX_TITLE_LENGTH = 200;
/** Keys that mean something to every object. No record is called so. */
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype", "toString"]);

function isStatus(value: unknown): value is Status {
  return value === "want" || value === "on" || value === "done" || value === "no";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function newStatusRecord(): Record<string, Status> {
  return Object.create(null) as Record<string, Status>;
}

function copyStatuses(source: Record<string, Status>): Record<string, Status> {
  const result = newStatusRecord();
  for (const key of Object.keys(source)) {
    const status = source[key];
    if (!RESERVED_KEYS.has(key) && isStatus(status)) result[key] = status;
  }
  return result;
}

function parseStatuses(value: unknown): Record<string, Status> {
  if (!isRecord(value)) return newStatusRecord();
  return mergeStatuses(newStatusRecord(), value);
}

function mergeStatuses(
  base: Record<string, Status>,
  incoming: Record<string, unknown>,
): Record<string, Status> {
  const result = copyStatuses(base);
  for (const key of Object.keys(incoming)) {
    const status = incoming[key];
    if (!RESERVED_KEYS.has(key) && isStatus(status)) result[key] = status;
  }
  return result;
}

function parseHttpUrl(value: unknown): { url: string; parsed: URL } | null {
  if (typeof value !== "string") return null;
  const url = value.trim();
  if (url === "") return null;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.hostname === "") return null;
  return { url, parsed };
}

function parseStoredLink(value: unknown): OwnLink | null {
  if (!isRecord(value)) return null;
  const parsed = parseHttpUrl(value.url);
  if (parsed === null) return null;
  if (typeof value.title !== "string") return null;
  const title = value.title.trim() === "" ? parsed.parsed.hostname : value.title;
  return { url: parsed.url, title };
}

function cleanLinks(items: unknown[]): OwnLink[] {
  const links: OwnLink[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const link = parseStoredLink(item);
    if (link === null || seen.has(link.url)) continue;
    seen.add(link.url);
    links.push(link);
  }
  return links;
}

function cloneLinks(links: OwnLink[]): OwnLink[] {
  return links.map((link) => ({ ...link }));
}

function mergeLinks(current: OwnLink[], incoming: unknown[]): OwnLink[] {
  const result = cleanLinks(current);
  const indexByUrl = new Map<string, number>();
  for (const [index, link] of result.entries()) {
    indexByUrl.set(link.url, index);
  }

  for (const link of cleanLinks(incoming)) {
    const title = link.title.slice(0, MAX_TITLE_LENGTH);
    const index = indexByUrl.get(link.url);
    if (index === undefined) {
      indexByUrl.set(link.url, result.length);
      result.push({ url: link.url, title });
    } else {
      const existing = result[index];
      if (existing !== undefined) {
        result[index] = { url: existing.url, title };
      }
    }
  }

  return result;
}

function ownSlug(slugByLegacyId: Record<string, string>, title: string): string | undefined {
  if (!Object.hasOwn(slugByLegacyId, title)) return undefined;
  const slug = slugByLegacyId[title];
  return typeof slug === "string" ? slug : undefined;
}

function parseLegacy(rawOld: string | null): Record<string, Status> {
  if (typeof rawOld !== "string") return newStatusRecord();

  let data: unknown;
  try {
    data = JSON.parse(rawOld);
  } catch {
    return newStatusRecord();
  }

  if (!isRecord(data)) return newStatusRecord();
  return parseStatuses(data);
}

export function emptyShelf(): Shelf {
  return {
    marks: newStatusRecord(),
    links: [],
    pending: newStatusRecord(),
  };
}

export function parseShelf(raw: string | null): Shelf {
  if (typeof raw !== "string") return emptyShelf();

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return emptyShelf();
  }

  if (!isRecord(data)) return emptyShelf();

  const rawMarks = Object.hasOwn(data, "marks") ? data.marks : undefined;
  const rawLinks = Object.hasOwn(data, "links") ? data.links : undefined;
  const rawPending = Object.hasOwn(data, "pending") ? data.pending : undefined;

  return {
    marks: parseStatuses(rawMarks),
    links: isUnknownArray(rawLinks) ? cleanLinks(rawLinks) : [],
    pending: parseStatuses(rawPending),
  };
}

export function migrateLegacy(
  shelf: Shelf,
  rawOld: string | null,
  slugByLegacyId: Record<string, string>,
): Shelf {
  const marks = copyStatuses(shelf.marks);
  const pending = copyStatuses(shelf.pending);

  for (const title of Object.keys(pending)) {
    const status = pending[title];
    if (!isStatus(status)) continue;
    const slug = ownSlug(slugByLegacyId, title);
    if (slug === undefined) continue;
    delete pending[title];
    if (!Object.hasOwn(marks, slug)) marks[slug] = status;
  }

  const old = parseLegacy(rawOld);
  for (const title of Object.keys(old)) {
    const status = old[title];
    if (!isStatus(status)) continue;
    const slug = ownSlug(slugByLegacyId, title);
    if (slug !== undefined) {
      if (!Object.hasOwn(marks, slug)) marks[slug] = status;
    } else if (!Object.hasOwn(pending, title)) {
      pending[title] = status;
    }
  }

  return { marks, links: cloneLinks(shelf.links), pending };
}

export function setMark(shelf: Shelf, slug: string, status: Status | null): Shelf {
  const marks = copyStatuses(shelf.marks);
  if (status === null) {
    delete marks[slug];
  } else {
    marks[slug] = status;
  }
  return {
    marks,
    links: cloneLinks(shelf.links),
    pending: copyStatuses(shelf.pending),
  };
}

export function addLink(
  shelf: Shelf,
  link: OwnLink,
): { ok: true; shelf: Shelf } | { ok: false; reason: "url" | "duplicate" } {
  const parsed = parseHttpUrl(link.url);
  if (parsed === null) return { ok: false, reason: "url" };
  if (shelf.links.some((item) => item.url === parsed.url)) {
    return { ok: false, reason: "duplicate" };
  }

  const title = link.title.trim().slice(0, MAX_TITLE_LENGTH) || parsed.parsed.hostname;
  return {
    ok: true,
    shelf: {
      marks: copyStatuses(shelf.marks),
      links: [...cloneLinks(shelf.links), { url: parsed.url, title }],
      pending: copyStatuses(shelf.pending),
    },
  };
}

export function removeLink(shelf: Shelf, url: string): Shelf {
  return {
    marks: copyStatuses(shelf.marks),
    links: cloneLinks(shelf.links.filter((link) => link.url !== url)),
    pending: copyStatuses(shelf.pending),
  };
}

/** Puts a removed link back at its old place if the shelf still fits into a file. */
export function restoreLink(shelf: Shelf, link: OwnLink, index: number): Shelf {
  const parsed = parseHttpUrl(link.url);
  if (parsed === null) return shelf;
  if (shelf.links.some((item) => item.url === parsed.url)) return shelf;

  const title = link.title.trim().slice(0, MAX_TITLE_LENGTH) || parsed.parsed.hostname;
  const links = cloneLinks(shelf.links);
  const at = Math.min(Math.max(Math.trunc(index) || 0, 0), links.length);
  links.splice(at, 0, { url: parsed.url, title });

  const next: Shelf = {
    marks: copyStatuses(shelf.marks),
    links,
    pending: copyStatuses(shelf.pending),
  };
  return canRestore(next) ? next : shelf;
}

export function exportShelf(shelf: Shelf): string {
  return JSON.stringify({
    app: "na-sluh",
    version: 1,
    marks: shelf.marks,
    links: shelf.links,
    pending: shelf.pending,
  });
}

export function importShelf(
  current: Shelf,
  text: string,
): { ok: true; shelf: Shelf } | { ok: false } {
  if (typeof text !== "string") return { ok: false };

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false };
  }

  if (!isRecord(data)) return { ok: false };
  if (!Object.hasOwn(data, "app") || data.app !== "na-sluh") return { ok: false };
  if (!Object.hasOwn(data, "version") || data.version !== 1) return { ok: false };
  if (!Object.hasOwn(data, "marks") || !Object.hasOwn(data, "links")) return { ok: false };
  if (!Object.hasOwn(data, "pending")) return { ok: false };

  const rawMarks = data.marks;
  const rawLinks = data.links;
  const rawPending = data.pending;
  if (!isRecord(rawMarks) || !isUnknownArray(rawLinks) || !isRecord(rawPending)) {
    return { ok: false };
  }

  return {
    ok: true,
    shelf: {
      marks: mergeStatuses(current.marks, rawMarks),
      links: mergeLinks(current.links, rawLinks),
      pending: mergeStatuses(current.pending, rawPending),
    },
  };
}

/** A file larger than this is not loaded. */
export const MAX_FILE_BYTES = 1024 * 1024;
/** Room kept free of links, so marks added later still fit into a loadable file. */
const MARKS_RESERVE_BYTES = 128 * 1024;

function fileBytes(shelf: Shelf): number {
  return new TextEncoder().encode(exportShelf(shelf)).length;
}

export function fitsFile(shelf: Shelf): boolean {
  const linkBytes = fileBytes({ ...emptyShelf(), links: shelf.links });
  // Marks take half of the reserve at most: the other half is for the ones added afterwards.
  return (
    linkBytes <= MAX_FILE_BYTES - MARKS_RESERVE_BYTES &&
    fileBytes(shelf) - linkBytes <= MARKS_RESERVE_BYTES / 2
  );
}

/** A file the site itself exported always comes back in. */
export function canRestore(shelf: Shelf): boolean {
  return fileBytes(shelf) <= MAX_FILE_BYTES;
}

/** A new link keeps the reserve for marks free, and the shelf still fits into a file. */
export function canAddLink(shelf: Shelf): boolean {
  const linkBytes = fileBytes({ ...emptyShelf(), links: shelf.links });
  return linkBytes <= MAX_FILE_BYTES - MARKS_RESERVE_BYTES && canRestore(shelf);
}
