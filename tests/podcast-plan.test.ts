import { expect, test } from "vitest";
import type { FeedItem } from "@/podcasts/feed";
import { EPISODE_LIMIT, type KnownEpisode, planSave, reviewReason } from "@/podcasts/plan";

const now = new Date("2026-02-01T12:00:00Z");
const day = 86_400_000;

function episode(number: number, changes: Partial<FeedItem> = {}): FeedItem {
  return {
    key: String(number),
    title: `Выпуск ${number}`,
    publishedAt: new Date("2026-01-01T12:00:00Z"),
    durationSeconds: 600,
    url: `https://example.org/${number}`,
    episodeType: "full",
    ...changes,
  };
}

function known(
  id: number,
  { key, title, publishedAt, durationSeconds, url }: FeedItem,
): KnownEpisode {
  return { id, key, title, publishedAt, durationSeconds, url };
}

test("причины проверки в порядке приоритета", () => {
  const trailer = episode(1, { episodeType: "trailer", durationSeconds: 1 });
  expect(reviewReason({ ...trailer, publishedAt: null }, now)).toBe("no_date");
  expect(reviewReason({ ...trailer, publishedAt: new Date(now.getTime() + day + 1) }, now)).toBe(
    "future_date",
  );
  expect(reviewReason(trailer, now)).toBe("trailer");
  expect(reviewReason(episode(1, { durationSeconds: 299 }), now)).toBe("short");
});

test("ровно сутки вперёд и ровно пять минут допустимы", () => {
  const item = episode(1, { publishedAt: new Date(now.getTime() + day), durationSeconds: 300 });
  expect(reviewReason(item, now)).toBeNull();
  expect(reviewReason(episode(1, { durationSeconds: null }), now)).toBeNull();
  expect(reviewReason(episode(1, { episodeType: "bonus" }), now)).toBeNull();
});

test.each([
  "Трейлер сезона",
  "Анонс: выпуск",
  "Вместе с тизером",
  "О ТРЕЙЛЕРАХ",
  "анонсы игр",
  "TeAsEr",
  "Новый TRAILER!",
])("заголовок «%s» требует проверки", (title) => {
  expect(reviewReason(episode(1, { title }), now)).toBe("trailer");
});

test.each([
  "анонсированные игры",
  "супертрейлер",
  "тизерный ролик",
  "trailers",
  "teaserboard",
  "pretrailer",
])("часть другого слова в «%s» не требует проверки", (title) => {
  expect(reviewReason(episode(1, { title }), now)).toBeNull();
});

test("из перемешанной ленты выбираются 30 самых новых до поиска совпадений", () => {
  expect(EPISODE_LIMIT).toBe(30);
  const dated = Array.from({ length: 31 }, (_, index) =>
    episode(index, { publishedAt: new Date(now.getTime() - index * day) }),
  );
  const items = [episode(32, { publishedAt: null }), ...dated.slice(15), ...dated.slice(0, 15)];
  const { insert, update } = planSave([known(42, episode(0)), known(43, episode(30))], items, now);
  expect(insert.map((item) => Number(item.key)).sort((a, b) => a - b)).toEqual(
    Array.from({ length: 29 }, (_, index) => index + 1),
  );
  expect(update).toEqual([known(42, episode(0, { publishedAt: now }))]);
});

test("при свободном месте выпуск без даты попадает на проверку", () => {
  const item = episode(1, { publishedAt: null });
  expect(planSave([], [item], now)).toEqual({
    insert: [{ ...item, status: "review", reason: "no_date" }],
    update: [],
  });
});

test("ключ приоритетнее адреса и заголовка даже у более позднего элемента массива", () => {
  const saved = known(42, episode(1));
  const byUrl = episode(2, { url: saved.url });
  const byTitle = episode(3, { title: "«ВЫПУСК» 1", durationSeconds: 601 });
  const byKey = episode(1, {
    title: "Новый заголовок",
    url: "https://example.org/new",
    episodeType: "trailer",
  });
  const { insert, update } = planSave([saved], [byUrl, byTitle, byKey], now);
  expect(update).toEqual([known(42, byKey)]);
  expect(insert).toHaveLength(2);
  expect(insert).toEqual(
    expect.arrayContaining([
      { ...byUrl, status: "published", reason: null },
      { ...byTitle, status: "published", reason: null },
    ]),
  );
});

test("адрес приоритетнее заголовка, одна запись обновляется только один раз", () => {
  const saved = known(42, episode(1));
  const byTitle = episode(2, { title: saved.title });
  const byUrl = episode(3, { url: saved.url });
  const { insert, update } = planSave([saved], [byTitle, byUrl], now);
  expect(update).toEqual([known(42, byUrl)]);
  expect(insert).toEqual([{ ...byTitle, status: "published", reason: null }]);
});

test("при нескольких совпадениях одного выпуска выбирается ключ, затем адрес", () => {
  const byKey = known(11, episode(1));
  const byUrl = known(12, episode(2));
  const byTitle = known(13, episode(3));
  const item = episode(1, { url: byUrl.url, title: byTitle.title });
  const saved = [byTitle, byUrl, byKey];
  expect(planSave(saved, [item], now)).toEqual({ insert: [], update: [known(11, item)] });
  const changedKey = { ...item, key: "новый" };
  expect(planSave(saved, [changedKey], now)).toEqual({
    insert: [],
    update: [known(12, changedKey)],
  });
});

test("заголовок совпадает в один день UTC при разных часовых поясах", () => {
  const saved = known(
    42,
    episode(1, { title: "Ёж", publishedAt: new Date("2026-01-02T01:00:00+03:00") }),
  );
  const item = episode(2, { title: "«ЕЖ»", publishedAt: new Date("2026-01-01T23:59:59Z") });
  expect(planSave([saved], [item], now)).toEqual({ insert: [], update: [known(42, item)] });
  const next = { ...item, publishedAt: new Date("2026-01-02T00:00:00Z") };
  expect(planSave([saved], [next], now)).toEqual({
    insert: [{ ...next, status: "review", reason: "repeat" }],
    update: [],
  });
});

test("два неизвестных дня не дают совпадения по заголовку", () => {
  const saved = known(42, episode(1, { publishedAt: null }));
  const item = episode(2, { title: saved.title, publishedAt: null });
  expect(planSave([saved], [item], now)).toEqual({
    insert: [{ ...item, status: "review", reason: "no_date" }],
    update: [],
  });
});

test.each([
  { key: "новый" },
  { title: "Выпуск 1." },
  { publishedAt: new Date("2026-01-01T12:01:00Z") },
  { durationSeconds: 601 },
  { url: "https://example.org/new" },
])("изменение одного поля вызывает обновление %o", (changes) => {
  const item = episode(1, changes);
  expect(planSave([known(42, episode(1))], [item], now)).toEqual({
    insert: [],
    update: [known(42, item)],
  });
});

test("пропуски даты и длительности сохраняют известные значения даже при обновлении", () => {
  const saved = known(42, episode(1));
  const missing = episode(1, { publishedAt: null, durationSeconds: null });
  expect(planSave([saved], [missing], now)).toEqual({ insert: [], update: [] });
  const changed = { ...missing, title: "Исправленный заголовок", episodeType: "trailer" as const };
  expect(planSave([saved], [changed], now)).toEqual({
    insert: [],
    update: [{ ...saved, title: changed.title }],
  });
});

test("одинаковые значения и смена только типа выпуска не вызывают обновления", () => {
  const saved = known(42, episode(1));
  expect(planSave([saved], [episode(1)], now)).toEqual({ insert: [], update: [] });
  expect(planSave([saved], [episode(1, { episodeType: "trailer" })], now)).toEqual({
    insert: [],
    update: [],
  });
});

test("план вставки содержит решение для каждого нового выпуска", () => {
  const full = episode(1);
  const future = episode(2, { publishedAt: new Date(now.getTime() + 2 * day) });
  const trailer = episode(3, { title: "Тизер" });
  const short = episode(4, { durationSeconds: 299 });
  const { insert, update } = planSave([], [full, future, trailer, short], now);
  expect(update).toEqual([]);
  expect(insert).toHaveLength(4);
  expect(insert).toEqual(
    expect.arrayContaining([
      { ...full, status: "published", reason: null },
      { ...future, status: "review", reason: "future_date" },
      { ...trailer, status: "review", reason: "trailer" },
      { ...short, status: "review", reason: "short" },
    ]),
  );
});

test("из новых повторов публикуется самый ранний независимо от порядка", () => {
  const early = episode(1, { title: "Ёж" });
  const later = episode(2, { title: "Еж", publishedAt: new Date("2026-01-02T00:00:00Z") });
  const latest = episode(3, { title: "«ЕЖ»", publishedAt: new Date("2026-01-03T00:00:00Z") });
  const { insert } = planSave([], [later, latest, early], now);
  expect(insert).toHaveLength(3);
  expect(insert).toEqual(
    expect.arrayContaining([
      { ...early, status: "published", reason: null },
      { ...later, status: "review", reason: "repeat" },
      { ...latest, status: "review", reason: "repeat" },
    ]),
  );
});

test("повтор требует известной одинаковой длительности и разных дней", () => {
  const saved = known(42, episode(1));
  const nextDay = new Date("2026-01-02T12:00:00Z");
  const different = episode(2, { title: saved.title, durationSeconds: 601, publishedAt: nextDay });
  const unknown = episode(3, {
    title: saved.title,
    durationSeconds: null,
    publishedAt: new Date("2026-01-03T12:00:00Z"),
  });
  const { insert } = planSave([saved], [different, unknown], now);
  expect(insert).toHaveLength(2);
  expect(insert).toEqual(
    expect.arrayContaining([
      { ...different, status: "published", reason: null },
      { ...unknown, status: "published", reason: null },
    ]),
  );
  expect(
    planSave([{ ...saved, durationSeconds: null }], [unknown], now).insert[0]?.reason,
  ).toBeNull();
  const dated = { ...different, durationSeconds: saved.durationSeconds };
  expect(planSave([{ ...saved, publishedAt: null }], [dated], now).insert[0]?.reason).toBeNull();
});

test("другая причина проверки важнее повтора", () => {
  const saved = known(42, episode(1, { durationSeconds: 100 }));
  const item = episode(2, {
    title: saved.title,
    durationSeconds: 100,
    publishedAt: new Date("2026-01-02T12:00:00Z"),
  });
  expect(planSave([saved], [item], now).insert).toEqual([
    { ...item, status: "review", reason: "short" },
  ]);
});

test("повторный запуск после вставки ничего не меняет", () => {
  const items = [
    episode(1),
    episode(2, { title: "Выпуск 1", publishedAt: new Date("2026-01-02T12:00:00Z") }),
    episode(3, { publishedAt: null, durationSeconds: null }),
    episode(4, { episodeType: "trailer" }),
  ];
  const first = planSave([], items, now);
  expect(first.insert).toHaveLength(items.length);
  const saved = first.insert.map((item, index) => known(index + 1, item));
  expect(planSave(saved, items, now)).toEqual({ insert: [], update: [] });
});
