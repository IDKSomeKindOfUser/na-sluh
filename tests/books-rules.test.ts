import { expect, test } from "vitest";
import type { BookPage } from "@/books/akniga";
import { decideBook } from "@/books/rules";

const base: BookPage = {
  url: "https://akniga.org/kniga",
  title: "Звонарь",
  authors: ["Меретина Катерина"],
  narrators: ["Солярис"],
  genre: "Фантастика, фэнтези",
  durationMinutes: 60,
  free: true,
};

function page(overrides: Partial<BookPage> = {}): BookPage {
  return { ...base, ...overrides };
}

test("подходящая книга публикуется в своей теме", () => {
  expect(decideBook(page())).toEqual({
    action: "publish",
    topic: "fantasy",
    kind: "audiobook",
    sitting: "hour",
  });
});

test.each([
  ["Фантастика, фэнтези", "fantasy", "audiobook"],
  ["Детективы, триллеры", "detective", "audiobook"],
  ["Роман, проза", "fic", "audiobook"],
  ["Ужасы, мистика", "fic", "audiobook"],
  ["Классика", "classic", "audiobook"],
  ["Психология, философия", "psychology", "audiobook"],
  ["Аудиоспектакли", "fic", "audio_drama"],
  ["Приключения", "fic", "audiobook"],
  ["История", "hist", "audiobook"],
  ["Научно-популярное", "sci", "audiobook"],
  ["Юмор, сатира", "fic", "audiobook"],
  ["Бизнес", "biz", "audiobook"],
  ["Аудиосказки и рассказы для детей", "kids", "audiobook"],
  ["Сказки", "kids", "audiobook"],
  ["Биографии, мемуары", "hist", "audiobook"],
  ["Медицина, здоровье", "health", "audiobook"],
  ["Путешествия", "travel", "audiobook"],
] as const)("жанр «%s» ведёт в тему %s с видом %s", (genre, topic, kind) => {
  expect(decideBook(page({ genre }))).toEqual({
    action: "publish",
    topic,
    kind,
    sitting: "hour",
  });
});

test.each([
  "Ранобэ, новеллы",
  "Эзотерика",
  "Разное",
  "Религия",
  "Поэзия",
  "Обучение",
  "На иностранных языках",
])("жанр «%s» не собирается", (genre) => {
  expect(decideBook(page({ genre }))).toEqual({ action: "skip", reason: "genre" });
});

test("книга без жанра пропускается", () => {
  expect(decideBook(page({ genre: null }))).toEqual({ action: "skip", reason: "genre" });
});

test.each([
  ["платная", page({ free: false }), "paid"],
  [
    "платная, без чтеца, без длительности и жанра",
    page({ free: false, narrators: [], durationMinutes: null, genre: null }),
    "paid",
  ],
  ["без чтеца", page({ narrators: [] }), "no_narrator"],
  [
    "без чтеца, без длительности и жанра",
    page({ narrators: [], durationMinutes: null, genre: null }),
    "no_narrator",
  ],
  ["без длительности", page({ durationMinutes: null }), "short"],
  ["без длительности и жанра", page({ durationMinutes: null, genre: null }), "short"],
  ["59 минут и без жанра", page({ durationMinutes: 59, genre: null }), "short"],
])("%s", (_name, book, reason) => {
  expect(decideBook(book)).toEqual({ action: "skip", reason });
});

test.each([
  [59, { action: "skip", reason: "short" }],
  [0, { action: "skip", reason: "short" }],
  [60, { action: "publish", topic: "fantasy", kind: "audiobook", sitting: "hour" }],
  [120, { action: "publish", topic: "fantasy", kind: "audiobook", sitting: "hour" }],
  [121, { action: "publish", topic: "fantasy", kind: "audiobook", sitting: "parts" }],
] as const)("длительность %i минут", (durationMinutes, expected) => {
  expect(decideBook(page({ durationMinutes }))).toEqual(expected);
});

test.each([
  "фрагмент",
  "Фрагмент",
  "ФРАГМЕНТ",
  "отрывок",
  "Отрывок",
  "ОТРЫВОК",
  "ознакомительный",
  "Ознакомительный",
  "Ознакомительный фрагмент",
])("слово «%s» в названии отправляет на проверку", (word) => {
  expect(decideBook(page({ title: `Звонарь. ${word} книги` }))).toEqual({
    action: "review",
    reason: "fragment",
    topic: "fantasy",
    kind: "audiobook",
    sitting: "hour",
  });
});

test("проверка на фрагмент сохраняет тему, вид и посадку", () => {
  expect(
    decideBook(
      page({
        title: "Звонарь (ОТРЫВОК)",
        genre: "Аудиоспектакли",
        durationMinutes: 121,
      }),
    ),
  ).toEqual({
    action: "review",
    reason: "fragment",
    topic: "fic",
    kind: "audio_drama",
    sitting: "parts",
  });
});

test("пропуск важнее проверки на фрагмент", () => {
  expect(decideBook(page({ title: "Звонарь. Фрагмент", free: false }))).toEqual({
    action: "skip",
    reason: "paid",
  });
  expect(decideBook(page({ title: "Звонарь. Отрывок", durationMinutes: 59 }))).toEqual({
    action: "skip",
    reason: "short",
  });
});
