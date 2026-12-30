import type { Activity, HomeEntry, Sitting } from "@/home/types";

export const TIME_MINUTES = [20, 30, 45, 60, 90, 120] as const;
export const TIME_LABELS = [
  "20 минут",
  "30 минут",
  "45 минут",
  "1 час",
  "1,5 часа",
  "2 часа",
] as const;

export const ACTIVITIES: { id: Activity; name: string; short: string; heading: string }[] = [
  { id: "train", name: "Тренировка", short: "Спорт", heading: "Для тренировки" },
  { id: "cook", name: "Готовка", short: "Готовка", heading: "Для готовки" },
  { id: "clean", name: "Уборка", short: "Уборка", heading: "Для уборки" },
  { id: "work", name: "Работа за ПК", short: "За ПК", heading: "Для работы за ПК" },
  { id: "sleep", name: "Перед сном", short: "На ночь", heading: "Перед сном" },
];

const FALLBACK_SITTINGS: Record<Sitting, Sitting[]> = {
  short: ["hour", "parts"],
  hour: ["short", "parts"],
  parts: ["hour", "short"],
};

export function wantedSitting(time: number, pieces: boolean): Sitting {
  if (pieces || time === 5) return "parts";
  if (time === 0 || time === 1) return "short";
  return "hour";
}

export function byRecommended(a: HomeEntry, b: HomeEntry): number {
  const aHasCover = a.cover !== null;
  const bHasCover = b.cover !== null;
  if (aHasCover !== bHasCover) return aHasCover ? -1 : 1;
  if (a.addedOn !== b.addedOn) {
    if (a.addedOn === null) return 1;
    if (b.addedOn === null) return -1;
    return a.addedOn < b.addedOn ? 1 : -1;
  }
  return a.id - b.id;
}

export function poolFor(
  entries: HomeEntry[],
  activity: Activity,
  time: number,
  pieces: boolean,
): { entries: HomeEntry[]; fallback: boolean } {
  const candidates = entries.filter((entry) => entry.activities.includes(activity));
  if (candidates.length === 0) return { entries: [], fallback: false };

  const wanted = wantedSitting(time, pieces);
  const exact = candidates.filter((entry) => entry.sitting === wanted);
  if (exact.length > 0) {
    return { entries: exact.sort(byRecommended), fallback: false };
  }

  for (const sitting of [...FALLBACK_SITTINGS[wanted], null]) {
    const group = candidates.filter((entry) => entry.sitting === sitting);
    if (group.length > 0) {
      return { entries: group.sort(byRecommended), fallback: true };
    }
  }
  return { entries: [], fallback: false };
}

export function currentPick(pool: HomeEntry[], slug: string | null): HomeEntry | null {
  return pool.find((entry) => entry.slug === slug) ?? pool[0] ?? null;
}

export function nextSlug(pool: HomeEntry[], slug: string | null): string | null {
  if (pool.length < 2) return null;
  const current = currentPick(pool, slug);
  const index = current === null ? -1 : pool.indexOf(current);
  const next = pool[(index + 1) % pool.length];
  return next ? next.slug : null;
}

export function otherPicks(pool: HomeEntry[], pick: HomeEntry | null): HomeEntry[] {
  return pool.filter((entry) => entry !== pick).slice(0, 3);
}
