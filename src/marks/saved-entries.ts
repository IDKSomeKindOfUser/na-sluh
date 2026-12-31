import type { HomeEntry } from "@/home/types";

const PORTION_SIZE = 500;

/** Records received from /api/entries; they stay for returning to /saved in this tab. */
const received = new Map<string, HomeEntry>();

export function savedEntry(slug: string): HomeEntry | undefined {
  return received.get(slug);
}

function entriesFromAnswer(value: unknown): HomeEntry[] | null {
  if (typeof value !== "object" || value === null) return null;
  const list = (value as { entries?: unknown }).entries;
  if (!Array.isArray(list)) return null;
  const good = list.every(
    (item) =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as { slug?: unknown }).slug === "string",
  );
  return good ? (list as HomeEntry[]) : null;
}

/** Asks for marked slugs in portions of 500, one after another. Unknown slugs go to onAnswer. */
export async function loadSavedEntries(
  slugs: string[],
  signal: AbortSignal,
  onAnswer: (unknown: string[]) => void,
): Promise<void> {
  for (let start = 0; start < slugs.length; start += PORTION_SIZE) {
    if (signal.aborted) return;
    const portion = slugs.slice(start, start + PORTION_SIZE);
    const response = await fetch("/api/entries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slugs: portion }),
      signal,
    });
    if (!response.ok) throw new Error(`entries: ${response.status}`);
    const entries = entriesFromAnswer(await response.json());
    if (signal.aborted) return;
    if (entries === null) throw new Error("entries: bad answer");

    const found = new Set<string>();
    for (const entry of entries) {
      received.set(entry.slug, entry);
      found.add(entry.slug);
    }
    const unknown = portion.filter((slug) => !found.has(slug));
    onAnswer(unknown);
  }
}
