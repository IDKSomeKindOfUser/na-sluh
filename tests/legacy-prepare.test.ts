import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { CoverFacts, LegacyData, LegacyItem, LinkFacts, NewLink } from "@/catalog/legacy";
import { prepareLegacy } from "@/catalog/legacy";
import coversJson from "../data/covers.json";
import rawItemsJson from "../data/legacy-items.json";
import linkFactsJson from "../data/link-facts.json";

const rawItems = rawItemsJson as LegacyItem[];
const realCovers = coversJson as Record<string, CoverFacts>;
const realFacts = linkFactsJson as Record<string, LinkFacts>;
const FULL_DATA: LegacyData = { items: rawItems, covers: realCovers, linkFacts: realFacts };

const table = (text: string): Record<string, string> =>
  Object.fromEntries(text.split(/\s+/).map((pair) => pair.split("=") as [string, string]));
const KIND_BY_CODE = table("pod=podcast yt=youtube book=audiobook drama=audio_drama");
const SITTING_BY_CODE = table("s=short h=hour l=parts");
const SOURCE_BY_HOST = table(
  `books.yandex.ru=yandex-books music.yandex.ru=yandex-music www.youtube.com=youtube akniga.org=akniga knigavuhe.org=knigavuhe www.litres.ru=litres`,
);
const VISIBLE_BASIS = table(
  `yandex-books=official_platform yandex-music=official_platform youtube=official_platform akniga=platform_rules litres=official_platform`,
);

const EXPECTED_SLUGS =
  `istorii-seriy-i-infakt trudnosti-perevoda polnaya-istoriya-seriy polnye-istorii-vselennyh
totalnye-razbory-syuzheta ne-banalnyy-pereskaz tak-bylo-v ves-syuzhet-igry
proshel-vse-igry-serii pereskazy-syuzhetov-seriy pereskazy-syuzhetov-populyarnyh-igr
kratkiy-loroved yaponskie-igry-bez-tayn aysbergi-po-igram istoriya-muzyki-v-igrah
kak-delayut-igry otvratitelnye-muzhiki nol-kadrov-v-sekundu beklog igratalk
vsya-istoriya-vselennoy polnyy-syuzhet-igr igrosyuzhet polnyy-lor-vselennyh
ves-lor-horrorov istorii-razrabotki-i-provalov ugolok-akra badcomedian monday-karma
podkasty-kinopoiska istoriya-sozdaniya-filmov kino-ogon-podkasty serial-za-30-minut
o-chem-byl-serial polnaya-istoriya-franshiz-uzhasov istorii-akterov-i-filmov
videoesse-po-istorii-kino hronologii-vselennyh neyroradio
nii-neopoznannyy-iskusstvennyy-intellekt podkast-o-mashinnom-obuchenii podlodka
generativnye-neyroseti radio-t ohota-na-elektroovets zhizn-3-0
garri-potter-i-metody-ratsionalnogo-myshleniya tothemoon novosti-ii
lektsii-pro-ai-i-razrabotku novosti-ai-i-deneg postnauka antropogenez-ru-i-drobyshevskiy
golyy-zemlekop naked-science teoriya-vsego podkasty-nauchnoy-rossii
kratkaya-istoriya-vremeni kratkaya-istoriya-pochti-vsego-na-svete dostayuschee-zveno
kursy-i-podkasty-arzamas koroche-istoriya posledniy-romanov dokumentalnye-filmy-redaktsii
sapiens-kratkaya-istoriya-chelovechestva ruzhya-mikroby-i-stal uroki-istorii
istoricheskiy-podkast tsifrovaya-istoriya drugaya-istoriya istoriya-dlya-sna
bolshie-istorii zapusk-zavtra podkasty-t-zh krov-pot-i-pikseli nazhmi-reset
poveliteli-doom korporatsiya-geniev delo-vsey-zhizni prodavets-obuvi istorii-osnovateley
osnovateli modnyy-podkast prostaya-ekonomika chtivo model-dlya-sborki rasskazy-o-konane
ivy velikiy-bog-pan rasskazy-klarka-eshtona-smita nochnaya-smena chernyy-otryad
pervyy-zakon voyna-krasnoy-korolevy sezon-groz obmany-lokka-lamory giperion
piknik-na-obochine metro-2033 strazha-strazha rasskazy-lyu-tsysinya zadacha-treh-tel`
    .trim()
    .split(/\s+/);

function makeItem(overrides: Partial<LegacyItem> & { t: string; u: string }): LegacyItem {
  return { c: "games", k: "yt", l: "h", by: "Автор", n: "Текст", a: ["work"], ...overrides };
}

function makeData(items: LegacyItem[], overrides: Partial<LegacyData> = {}): LegacyData {
  const covers: Record<string, CoverFacts> = {};
  for (const item of items) {
    if (item.img) covers[item.img] = { width: 360, height: 360, color: "#112233" };
  }
  return { items, covers, linkFacts: {}, ...overrides };
}

interface ExpectedLink {
  url: string;
  sourceId: string;
  position: number;
  access: "free" | "paid";
  isSearch: boolean;
  basis: string | null;
  hidden: boolean;
  hiddenReason: string | null;
  narrator: string | null;
  durationMinutes: number | null;
}

function expectedLinksFor(item: LegacyItem, factsMap: Record<string, LinkFacts>): ExpectedLink[] {
  const candidates: [url: string, isMain: boolean][] = [[item.u, true]];
  if (item.y) candidates.push([item.y, false]);
  if (item.ag) candidates.push([`https://akniga.org/${item.ag}`, false]);
  if (item.kv) candidates.push([`https://knigavuhe.org/book/${item.kv}/`, false]);
  if (item.lt) candidates.push([item.lt, false]);
  const seen = new Set<string>();
  const result: ExpectedLink[] = [];
  for (const [url, isMain] of candidates) {
    if (seen.has(url)) continue;
    seen.add(url);
    const sourceId = SOURCE_BY_HOST[new URL(url).host];
    if (!sourceId) throw new Error(`неизвестный хост в тесте: ${url}`);
    const facts = factsMap[url];
    const basis =
      facts?.basis ?? (sourceId === "knigavuhe" ? null : (VISIBLE_BASIS[sourceId] ?? null));
    const hiddenReason = facts?.hiddenReason ?? null;
    const hidden = hiddenReason !== null || (sourceId === "knigavuhe" && !facts?.basis);
    const paid = sourceId === "yandex-books" || sourceId === "litres" || (isMain && item.p === 1);
    result.push({
      url,
      sourceId,
      position: result.length,
      access: paid ? "paid" : "free",
      isSearch: isMain && item.s === 1,
      basis,
      hidden,
      hiddenReason,
      narrator: facts?.narrator ?? null,
      durationMinutes: facts?.durationMinutes ?? null,
    });
  }
  return result;
}

function expectedSitting(item: LegacyItem, links: ExpectedLink[]): string {
  const old = SITTING_BY_CODE[item.l] ?? "short";
  if (item.k !== "book" || item.l !== "s") return old;
  if (item.t.startsWith("Рассказы") || item.t === "Ночная смена") return "short";
  const first = links.find((link) => !link.hidden);
  return first && (first.durationMinutes ?? 0) > 120 ? "parts" : "short";
}

function expectLinks(actual: NewLink[], expected: ExpectedLink[]): void {
  expect(actual).toHaveLength(expected.length);
  for (const [index, exp] of expected.entries()) {
    const link = actual[index];
    if (!link) throw new Error(`нет ссылки ${index}`);
    const line = (value: NewLink | ExpectedLink) =>
      `${value.url}|${value.sourceId}|${value.position}|${value.access}|${value.isSearch ?? false}|${value.basis ?? null}|${value.narrator ?? null}|${value.durationMinutes ?? null}`;
    expect(line(link)).toBe(line(exp));
    if (exp.hidden) {
      expect(link.hiddenAt).toBeInstanceOf(Date);
      expect((link.hiddenAt as Date).getTime()).not.toBeNaN();
      if (exp.hiddenReason !== null) {
        expect(link.hiddenReason).toBe(exp.hiddenReason);
      } else {
        expect(link.hiddenReason?.length ?? 0).toBeGreaterThan(0);
      }
    } else {
      expect(link.hiddenAt).toBeNull();
      expect(link.hiddenReason).toBeNull();
    }
  }
}

function expectFailure(action: () => unknown, messagePart: string): void {
  let caught: unknown;
  try {
    action();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(Error);
  expect((caught as Error).message).toContain(messagePart);
}

test("готовит все 102 записи с настоящими обложками и фактами ссылок", () => {
  expect(rawItems).toHaveLength(102);
  const prepared = prepareLegacy(FULL_DATA);
  expect(prepared).toHaveLength(102);
  for (const [index, item] of rawItems.entries()) {
    const preparedEntry = prepared[index];
    if (!preparedEntry) throw new Error(`нет подготовленной записи ${index}`);
    const expectedLinks = expectedLinksFor(item, realFacts);
    const { entry } = preparedEntry;
    expect(`${entry.legacyId}|${entry.title}|${entry.author}|${entry.note}|${entry.slug}`).toBe(
      `${item.t}|${item.t}|${item.by}|${item.n}|${EXPECTED_SLUGS[index]}`,
    );
    expect(
      `${entry.status}|${entry.ownerPick}|${entry.topicId}|${entry.activities?.join(",")}|${entry.kind}|${entry.sitting}|${entry.addedOn ?? ""}`,
    ).toBe(
      `${expectedLinks.some((link) => !link.hidden) ? "published" : "review"}|true|${item.c}|${item.a.join(",")}|${KIND_BY_CODE[item.k]}|${expectedSitting(item, expectedLinks)}|${item.d ?? ""}`,
    );
    const cover = item.img ? realCovers[item.img] : undefined;
    if (item.img && !cover) throw new Error(`нет обложки ${item.img}`);
    expect(
      `${entry.cover ?? ""}|${entry.coverWidth ?? ""}|${entry.coverHeight ?? ""}|${entry.color ?? ""}`,
    ).toBe(item.img && cover ? `${item.img}|${cover.width}|${cover.height}|${cover.color}` : "|||");
    expectLinks(preparedEntry.links, expectedLinks);
  }
});

test("итоги по 102 записям: slug, статусы, скрытые ссылки и посадка", () => {
  const prepared = prepareLegacy(FULL_DATA);
  const entries = prepared.map((item) => item.entry);
  const allLinks = prepared.flatMap((item) => item.links);
  expect(new Set(entries.map((entry) => entry.slug)).size).toBe(102);
  expect(allLinks).toHaveLength(131);
  expect(entries.filter((entry) => entry.status === "published")).toHaveLength(99);
  const review = entries.filter((entry) => entry.status === "review").map((entry) => entry.title);
  expect(review.sort()).toEqual(["Достающее звено", "Жизнь 3.0", "Корпорация гениев"].sort());
  const hidden = allLinks.filter((link) => link.hiddenAt !== null);
  expect(hidden).toHaveLength(11);
  const hiddenCounts = Object.fromEntries(
    ["knigavuhe", "litres", "akniga", "yandex-books"].map((sourceId) => [
      sourceId,
      hidden.filter((link) => link.sourceId === sourceId).length,
    ]),
  );
  expect(hiddenCounts).toEqual({ knigavuhe: 7, litres: 2, akniga: 1, "yandex-books": 1 });
  expect(
    hidden.filter((link) => link.sourceId === "knigavuhe").every((link) => link.basis === null),
  ).toBe(true);
  const oldSitting = new Map(rawItems.map((item) => [item.t, SITTING_BY_CODE[item.l] ?? "short"]));
  const changed = prepared
    .filter((item) => item.entry.sitting !== oldSitting.get(item.entry.title))
    .map((item) => `${item.entry.title}:${item.entry.sitting}`)
    .sort()
    .join("|");
  expect(changed).toBe(
    "Великий бог Пан:parts|Краткая история времени:parts|Пикник на обочине:parts",
  );
});

test("data/legacy-items.json совпадает с массивом I в index.html", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const a = html.indexOf("const I=[");
  const b = html.indexOf("\n];", a);
  const p0 = html.lastIndexOf("const yt=", a);
  const p1 = html.indexOf("\n", html.indexOf("const lr=", p0));
  const extracted: unknown = Function(`${html.slice(p0, p1)};return ${html.slice(a + 8, b + 2)}`)();
  expect(extracted).toEqual(rawItemsJson);
});

test("складывает ссылки по порядку, пропускает повторы и берёт факты из linkFacts", () => {
  const u = "https://music.yandex.ru/album/12345";
  const y = "https://www.youtube.com/watch?v=abc";
  const ag = "akniga-test-path";
  const agUrl = `https://akniga.org/${ag}`;
  const kv = "kv-test-path";
  const kvUrl = `https://knigavuhe.org/book/${kv}/`;
  const lt = "https://www.litres.ru/audiobook/test-book/";
  const item = makeItem({ t: "Сборная запись", k: "book", l: "l", u, y, ag, kv, lt, s: 1, p: 1 });
  const linkFacts: Record<string, LinkFacts> = {
    [u]: { narrator: "Чтец главный", durationMinutes: 300 },
    [y]: { narrator: "Чтец ютуб", durationMinutes: 30 },
    [agUrl]: { narrator: "Чтец akniga", durationMinutes: 40 },
  };
  const prepared = prepareLegacy(makeData([item], { linkFacts }));
  const entry = prepared[0];
  if (!entry) throw new Error("нет записи");
  expectLinks(entry.links, expectedLinksFor(item, linkFacts));
  expect(
    entry.links
      .map((link) => `${link.url}:${link.position}:${link.isSearch}:${link.access}`)
      .join("|"),
  ).toBe(
    `${u}:0:true:paid|${y}:1:false:free|${agUrl}:2:false:free|${kvUrl}:3:false:free|${lt}:4:false:paid`,
  );
});

test("basis из facts открывает knigavuhe и заменяет основу платформы", () => {
  const kvUrl = "https://knigavuhe.org/book/opened/";
  const authorUrl = "https://akniga.org/author-basis";
  const items = [
    makeItem({ t: "Открытая книга", k: "book", l: "l", u: kvUrl, kv: "opened" }),
    makeItem({ t: "Основа автора", k: "book", l: "h", u: authorUrl }),
  ];
  const linkFacts: Record<string, LinkFacts> = {
    [kvUrl]: { basis: "free_license", narrator: "Чтец", durationMinutes: 10 },
    [authorUrl]: { basis: "author" },
  };
  const prepared = prepareLegacy(makeData(items, { linkFacts }));
  expect(prepared[0]?.entry.status).toBe("published");
  expect(prepared[0]?.links).toHaveLength(1);
  const opened = prepared[0]?.links[0];
  expect(`${opened?.basis}|${opened?.hiddenAt}|${opened?.hiddenReason}|${opened?.narrator}`).toBe(
    "free_license|null|null|Чтец",
  );
  const author = prepared[1]?.links[0];
  expect(`${author?.basis}|${author?.hiddenAt}`).toBe("author|null");
});

test("hiddenReason скрывает ссылку, сохраняя основу, и запись без видимых ссылок уходит в review", () => {
  const aknigaUrl = "https://akniga.org/hidden-reason";
  const litresUrl = "https://www.litres.ru/audiobook/hidden-reason/";
  const kvHiddenUrl = "https://knigavuhe.org/book/hidden-basis/";
  const partialAk = "https://akniga.org/hidden-partial";
  const visibleYoutube = "https://www.youtube.com/watch?v=1";
  const items = [
    makeItem({ t: "Скрытая akniga", k: "book", l: "h", u: aknigaUrl }),
    makeItem({ t: "Скрытый Litres", k: "book", l: "h", u: litresUrl }),
    makeItem({ t: "Knigavuhe с причиной", k: "book", l: "h", u: kvHiddenUrl, kv: "hidden-basis" }),
    makeItem({ t: "Одна видимая", k: "book", l: "h", u: partialAk, y: visibleYoutube }),
  ];
  const linkFacts: Record<string, LinkFacts> = {
    [aknigaUrl]: { hiddenReason: "Страница закрыта" },
    [litresUrl]: { hiddenReason: "Нет в продаже" },
    [kvHiddenUrl]: { basis: "free_license", hiddenReason: "Скрыта по жалобе" },
    [partialAk]: { hiddenReason: "Тоже закрыта" },
  };
  const prepared = prepareLegacy(makeData(items, { linkFacts }));
  const first = (index: number) => prepared[index]?.links[0];
  expect(prepared[0]?.entry.status).toBe("review");
  expect(first(0)).toMatchObject({ basis: "platform_rules", hiddenReason: "Страница закрыта" });
  expect(first(0)?.hiddenAt).toBeInstanceOf(Date);
  expect(prepared[1]?.entry.status).toBe("review");
  expect(first(1)).toMatchObject({ basis: "official_platform", access: "paid" });
  expect(first(1)?.hiddenAt).toBeInstanceOf(Date);
  expect(first(1)?.hiddenReason).toBe("Нет в продаже");
  expect(prepared[2]?.entry.status).toBe("review");
  expect(prepared[2]?.links).toHaveLength(1);
  expect(first(2)).toMatchObject({ basis: "free_license", hiddenReason: "Скрыта по жалобе" });
  expect(first(2)?.hiddenAt).toBeInstanceOf(Date);
  expect(prepared[3]?.entry.status).toBe("published");
  expect(first(3)).toMatchObject({ hiddenReason: "Тоже закрыта" });
  expect(first(3)?.hiddenAt).toBeInstanceOf(Date);
  expect(prepared[3]?.links[1]?.hiddenAt).toBeNull();
  expect(prepared[3]?.links[1]?.basis).toBe("official_platform");
});

test("для книги «s» с длинной первой видимой ссылкой ставит parts, кроме рассказов", () => {
  const book = (t: string, u: string, extra: Partial<LegacyItem> = {}) =>
    makeItem({ t, k: "book", l: "s", u, ...extra });
  const items = [
    book("Длинная книга", "https://akniga.org/long-book"),
    book("Ровно два часа", "https://akniga.org/exact-book"),
    book("Рассказы длинные", "https://akniga.org/tales"),
    book("Ночная смена", "https://akniga.org/night-shift"),
    makeItem({ t: "Не книга", k: "yt", l: "s", u: "https://www.youtube.com/@not-book/videos" }),
    book("Книга без длительности", "https://akniga.org/no-duration"),
    book("Скрытая первая короткая", "https://knigavuhe.org/book/hidden-short/", {
      kv: "hidden-short",
      ag: "hidden-short-ag",
    }),
    book("Скрытая первая длинная", "https://knigavuhe.org/book/hidden-long/", {
      kv: "hidden-long",
      ag: "hidden-long-ag",
    }),
    book("Скрытая причина короткая", "https://www.youtube.com/watch?v=hr-short", {
      y: "https://akniga.org/hr-short-visible",
    }),
    book("Скрытая причина длинная", "https://www.youtube.com/watch?v=hr-long", {
      y: "https://akniga.org/hr-long-visible",
    }),
  ];
  const linkFacts: Record<string, LinkFacts> = {
    "https://akniga.org/long-book": { durationMinutes: 121 },
    "https://akniga.org/exact-book": { durationMinutes: 120 },
    "https://akniga.org/tales": { durationMinutes: 500 },
    "https://akniga.org/night-shift": { durationMinutes: 500 },
    "https://www.youtube.com/@not-book/videos": { durationMinutes: 500 },
    "https://knigavuhe.org/book/hidden-short/": { durationMinutes: 500 },
    "https://akniga.org/hidden-short-ag": { durationMinutes: 50 },
    "https://knigavuhe.org/book/hidden-long/": { durationMinutes: 10 },
    "https://akniga.org/hidden-long-ag": { durationMinutes: 500 },
    "https://www.youtube.com/watch?v=hr-short": { hiddenReason: "Скрыта", durationMinutes: 500 },
    "https://akniga.org/hr-short-visible": { durationMinutes: 50 },
    "https://www.youtube.com/watch?v=hr-long": { hiddenReason: "Скрыта", durationMinutes: 10 },
    "https://akniga.org/hr-long-visible": { durationMinutes: 121 },
  };
  const prepared = prepareLegacy(makeData(items, { linkFacts }));
  expect(prepared.map((item) => [item.entry.title, item.entry.sitting])).toEqual([
    ["Длинная книга", "parts"],
    ["Ровно два часа", "short"],
    ["Рассказы длинные", "short"],
    ["Ночная смена", "short"],
    ["Не книга", "short"],
    ["Книга без длительности", "short"],
    ["Скрытая первая короткая", "short"],
    ["Скрытая первая длинная", "parts"],
    ["Скрытая причина короткая", "short"],
    ["Скрытая причина длинная", "parts"],
  ]);
});

test("добавляет автора к slug при совпадении адресов записей", () => {
  const sameTitle = prepareLegacy(
    makeData([
      makeItem({ t: "Одно название", by: "Первый автор", u: "https://www.youtube.com/@1" }),
      makeItem({ t: "Одно название", by: "Второй автор", u: "https://www.youtube.com/@2" }),
    ]),
  );
  expect(sameTitle.map((item) => item.entry.slug)).toEqual([
    "odno-nazvanie",
    "odno-nazvanie-vtoroy-avtor",
  ]);
  const sameSlug = prepareLegacy(
    makeData([
      makeItem({ t: "Café", by: "Первый автор", u: "https://www.youtube.com/@3" }),
      makeItem({ t: "Cafe", by: "Второй автор", u: "https://www.youtube.com/@4" }),
    ]),
  );
  expect(sameSlug.map((item) => item.entry.slug)).toEqual(["cafe", "cafe-vtoroy-avtor"]);
});

test("падает, если заняты оба варианта slug, и называет запись", () => {
  const items = [
    makeItem({ t: "Одно название", by: "Кто-то", u: "https://www.youtube.com/@1" }),
    makeItem({ t: "Одно название Автор", by: "Нейтральный", u: "https://www.youtube.com/@2" }),
    makeItem({ t: "Одно название", by: "Автор", u: "https://www.youtube.com/@3" }),
  ];
  expectFailure(() => prepareLegacy(makeData(items)), "Одно название");
});

test("падает на плохих данных и называет запись", () => {
  const cases: { item: LegacyItem; covers?: Record<string, CoverFacts> }[] = [
    { item: makeItem({ t: "Неизвестная тема", c: "space", u: "https://akniga.org/bad-c" }) },
    { item: makeItem({ t: "Неизвестный вид", k: "video", u: "https://akniga.org/bad-k" }) },
    { item: makeItem({ t: "Неизвестная посадка", l: "x", u: "https://akniga.org/bad-l" }) },
    { item: makeItem({ t: "Неизвестное занятие", a: ["dance"], u: "https://akniga.org/bad-a" }) },
    { item: makeItem({ t: "Чужой хост", u: "https://example.com/audio" }) },
    {
      item: makeItem({ t: "Нет обложки", img: "nope", u: "https://akniga.org/no-cover" }),
      covers: {},
    },
    { item: makeItem({ t: "!!! ... ---", u: "https://akniga.org/empty-title" }) },
  ];
  for (const { item, covers } of cases) {
    expectFailure(() => prepareLegacy(makeData([item], covers ? { covers } : {})), item.t);
  }
});

test("падает на адресе из linkFacts без ссылки и называет адрес", () => {
  const item = makeItem({ t: "Обычная запись", u: "https://akniga.org/ordinary" });
  const linkFacts: Record<string, LinkFacts> = { "https://akniga.org/typo": { narrator: "Чтец" } };
  expectFailure(() => prepareLegacy(makeData([item], { linkFacts })), "https://akniga.org/typo");
});

test("падает на адресе в двух записях и называет запись", () => {
  const items = [
    makeItem({ t: "Первая запись", u: "https://akniga.org/shared" }),
    makeItem({ t: "Вторая запись", u: "https://www.youtube.com/@2", ag: "shared" }),
  ];
  expectFailure(() => prepareLegacy(makeData(items)), "Вторая запись");
});
