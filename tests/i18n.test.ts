import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalogHref, SITTING_LABELS } from "@/catalog/filters";
import { SOURCE_ROWS, TOPIC_ROWS } from "@/catalog/legacy";
import { formatDuration, formatEpisodeDuration, KIND_LABELS } from "@/home/format";
import { ACTIVITIES, TIME_LABELS } from "@/home/recommend";
import { stateHref } from "@/home/state";
import { en } from "@/i18n/en";
import { localPath, stripLang } from "@/i18n/lang";
import { ru } from "@/i18n/ru";
import { texts } from "@/i18n/texts";
import { sourceName, TOPIC_ID_BY_NAME, topicName } from "@/i18n/topics";
import { SITE_DESCRIPTION, SITE_NAME } from "@/site";

const CYRILLIC = /[а-яё]/i;

/** Every leaf of a dictionary as "a.b.c" → value. */
function leaves(node: unknown, path = ""): Map<string, unknown> {
  if (typeof node !== "object" || node === null) return new Map([[path, node]]);
  const found = new Map<string, unknown>();
  for (const [key, value] of Object.entries(node)) {
    for (const [inner, leaf] of leaves(value, path === "" ? key : `${path}.${key}`)) {
      found.set(inner, leaf);
    }
  }
  return found;
}

describe("addresses", () => {
  const pairs: [string, string][] = [
    ["/", "/en"],
    ["/?do=train&time=20", "/en?do=train&time=20"],
    ["/catalog", "/en/catalog"],
    ["/catalog?q=a&page=2", "/en/catalog?q=a&page=2"],
    ["/item/some-book", "/en/item/some-book"],
    ["/saved", "/en/saved"],
    ["/privacy", "/en/privacy"],
  ];

  it("adds /en for English and leaves Russian addresses alone", () => {
    for (const [russian, english] of pairs) {
      expect(localPath("ru", russian)).toBe(russian);
      expect(localPath("en", russian)).toBe(english);
    }
  });

  it("strips the prefix back", () => {
    for (const [russian, english] of pairs) {
      expect(stripLang(english)).toEqual({ lang: "en", path: russian });
      expect(stripLang(russian)).toEqual({ lang: "ru", path: russian });
    }
    expect(stripLang("/en/")).toEqual({ lang: "en", path: "/" });
  });

  it("does not take /english for the prefix", () => {
    expect(stripLang("/english")).toEqual({ lang: "ru", path: "/english" });
    expect(stripLang("/en-manifest.webmanifest")).toEqual({
      lang: "ru",
      path: "/en-manifest.webmanifest",
    });
  });

  it("builds home and catalogue addresses in both languages", () => {
    const home = { activity: "cook", time: 1, pieces: false, slug: null } as const;
    expect(stateHref(home)).toBe("/");
    expect(stateHref(home, "en")).toBe("/en");
    expect(stateHref({ ...home, activity: "train" }, "en")).toBe("/en?do=train");
    const all = { query: "", topic: null, kind: null, sitting: null, page: 1 };
    expect(catalogHref(all)).toBe("/catalog");
    expect(catalogHref(all, "en")).toBe("/en/catalog");
    expect(catalogHref({ ...all, page: 2 }, "en")).toBe("/en/catalog?page=2");
  });
});

describe("durations", () => {
  it("has English units and keeps Russian by default", () => {
    expect(formatDuration(45, "en")).toBe("45 min");
    expect(formatDuration(120, "en")).toBe("2 h");
    expect(formatDuration(125, "en")).toBe("2 h 5 min");
    expect(formatDuration(125)).toBe("2 ч 5 мин");
    expect(formatEpisodeDuration(90, "en")).toBe("2 min");
    expect(formatEpisodeDuration(90)).toBe("2 мин");
  });
});

describe("dictionaries", () => {
  const russian = leaves(ru);
  const english = leaves(en);

  it("are picked by language", () => {
    expect(texts("ru")).toBe(ru);
    expect(texts("en")).toBe(en);
  });

  it("have the same keys and the same kinds of values", () => {
    expect([...english.keys()].sort()).toEqual([...russian.keys()].sort());
    for (const [key, value] of russian) {
      const other = english.get(key);
      expect(typeof other, key).toBe(typeof value);
      if (typeof value === "function") {
        expect((other as (...args: unknown[]) => unknown).length, key).toBe(value.length);
      }
    }
  });

  it("hold the whole interface", () => {
    expect(russian.size).toBeGreaterThan(150);
  });

  it("have no Cyrillic in the English file", () => {
    expect(readFileSync("src/i18n/en.ts", "utf8")).not.toMatch(CYRILLIC);
  });

  it("repeat the Russian constants the site already has", () => {
    expect(ru.site.name).toBe(SITE_NAME);
    expect(ru.site.description).toBe(SITE_DESCRIPTION);
    expect(ru.kinds).toEqual(KIND_LABELS);
    expect(ru.sittings).toEqual(SITTING_LABELS);
    expect(ru.times).toEqual([...TIME_LABELS]);
    for (const { id, name, short, heading } of ACTIVITIES) {
      expect(ru.activities[id]).toEqual({ name, short, heading });
    }
  });

  it("name kinds, lengths, times and activities as agreed", () => {
    expect(en.site.name).toBe("Na Sluh");
    expect(en.site.description).toBe(
      "Something to listen to while your hands are busy: audiobooks, podcasts and YouTube channels in Russian.",
    );
    expect(en.catalog.description).toBe(
      "Audiobooks, podcasts and YouTube channels in Russian: pick something for while your hands are busy.",
    );
    expect(en.kinds).toEqual({
      podcast: "Podcast",
      youtube: "YouTube channel",
      audiobook: "Audiobook",
      audio_drama: "Audio drama",
    });
    expect(en.sittings).toEqual({
      short: "20–30 minutes",
      hour: "45–90 minutes",
      parts: "In parts",
    });
    expect(en.times).toEqual([
      "20 minutes",
      "30 minutes",
      "45 minutes",
      "1 hour",
      "1.5 hours",
      "2 hours",
    ]);
    expect(en.activities).toEqual({
      train: { name: "Workout", short: "Workout", heading: "For a workout" },
      cook: { name: "Cooking", short: "Cooking", heading: "For cooking" },
      clean: { name: "Cleaning", short: "Cleaning", heading: "For cleaning" },
      work: { name: "Computer work", short: "Desk", heading: "For computer work" },
      sleep: { name: "Before bed", short: "Bedtime", heading: "Before bed" },
    });
    expect(en.mark).toMatchObject({ stem: "Save", off: "", on: "d" });
    expect(ru.mark).toMatchObject({ stem: "Отлож", off: "ить", on: "ено" });
  });

  it.each([
    ["Кусками", "In parts"],
    ["Сколько времени", "How long"],
    ["Другое", "Another one"],
    ["Пока пусто", "Nothing here yet"],
    ["Под это дело записей ещё нет.", "There is nothing for this yet."],
    ["Под такое время ничего нет, вот ближайшее.", "Nothing fits this time. Here is the closest."],
    ["Такой записи нет", "Page not found"],
    ["В каталог", "Go to catalog"],
    ["Весь каталог", "Full catalog"],
    ["Где слушать", "Where to listen"],
    ["Где ещё", "Also on"],
    ["Когда слушать", "Good for"],
    ["Похожее", "Similar"],
    ["Выбор автора", "Editor's pick"],
    ["Дослушано", "Finished"],
    ["Не зашло", "Not for me"],
    ["Продолжить", "Continue"],
    ["Таймер сработал", "Timer ended"],
    ["На площадку", "Open source page"],
    ["Источник не отвечает", "Source isn't responding"],
  ])("translates «%s» as agreed", (from, to) => {
    const keys = [...russian].filter(([, value]) => value === from).map(([key]) => key);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) expect(english.get(key), key).toBe(to);
  });

  it("fill in numbers and names", () => {
    expect(ru.catalog.pageOf(2, 5)).toBe("Страница 2 из 5");
    expect(en.catalog.pageOf(2, 5)).toBe("Page 2 of 5");
    expect(ru.results.count(3)).toBe("Найдено · 3");
    expect(en.results.count(3)).toBe("Found · 3");
    expect(ru.a11y.newTabName("X")).toBe("X (в новой вкладке)");
    expect(en.a11y.newTabName("X")).toBe("X (opens in a new tab)");
    expect(ru.player.jumpAria(ru.player.back, 15)).toBe("Назад на 15 секунд");
    expect(en.player.jumpAria(en.player.back, 15)).toBe("Back 15 seconds");
    expect(ru.format.speed(1.5)).toBe("1,5×");
    expect(en.format.speed(1.5)).toBe("1.5×");
    expect(ru.format.dateLocale).toBe("ru-RU");
    expect(en.format.dateLocale).toBe("en-GB");
  });
});

describe("topics and platforms", () => {
  const english: Record<string, string> = {
    games: "Games",
    film: "Film",
    ai: "AI",
    sci: "Science",
    hist: "History",
    biz: "Business",
    fic: "Fiction",
    detective: "Detective",
    fantasy: "Sci-fi and fantasy",
    classic: "Classics",
    psychology: "Psychology",
    health: "Health",
    travel: "Travel",
    languages: "Languages",
    kids: "Children",
    culture: "Culture",
  };

  it("translates every topic the catalogue is filled with", () => {
    for (const { id, name } of TOPIC_ROWS) {
      expect(TOPIC_ID_BY_NAME[name], name).toBe(id);
      expect(topicName("en", name)).toEqual({ text: english[id] });
      expect(topicName("ru", name)).toEqual({ text: name });
    }
  });

  it("marks an unknown Russian topic as Russian on the English page", () => {
    expect(topicName("en", "Садоводство")).toEqual({ text: "Садоводство", lang: "ru" });
    expect(topicName("ru", "Садоводство")).toEqual({ text: "Садоводство" });
  });

  it("translates platform names that are Russian", () => {
    expect(sourceName("en", "Яндекс Книги")).toEqual({ text: "Yandex Books" });
    expect(sourceName("en", "Яндекс Музыка")).toEqual({ text: "Yandex Music" });
    expect(sourceName("en", "Литрес")).toEqual({ text: "Litres" });
    expect(sourceName("en", "akniga")).toEqual({ text: "akniga" });
    expect(sourceName("en", "Новая площадка")).toEqual({ text: "Новая площадка", lang: "ru" });
    for (const { name } of SOURCE_ROWS) {
      expect(sourceName("en", name).text).not.toMatch(CYRILLIC);
      expect(sourceName("ru", name)).toEqual({ text: name });
    }
  });
});
