import { expect, test } from "vitest";
import { slugify } from "@/catalog/slug";

const CASES: [title: string, expected: string][] = [
  ["Ивы", "ivy"],
  ["S.T.A.L.K.E.R.: Тень", "s-t-a-l-k-e-r-ten"],
  ["(Не)банальный пересказ", "ne-banalnyy-pereskaz"],
  ["Café", "cafe"],
  ["Cafe\u0301", "cafe"],
  ["Don't", "dont"],
  ["O’Neil", "oneil"],
  ['"Quoted" and «quoted»', "quoted-and-quoted"],
  ['foo"bar«baz»', "foobarbaz"],
  ["Привет, мир!", "privet-mir"],
  ["  ---Hello___world!!  ", "hello-world"],
  ["Метро 2033", "metro-2033"],
  ["Ёжик", "ezhik"],
  ["Краткий", "kratkiy"],
  ["Съешь ещё", "sesh-esche"],
  [
    "а б в г д е ё ж з и й к л м н о п р с т у ф х ц ч ш щ ъ ы ь э ю я",
    "a-b-v-g-d-e-e-zh-z-i-y-k-l-m-n-o-p-r-s-t-u-f-h-ts-ch-sh-sch-y-e-yu-ya",
  ],
];

test.each(CASES)("превращает название %j в адрес %j", (title, expected) => {
  expect(slugify(title)).toBe(expected);
});

test.each(["", "!!! ... ---", "«»"])("название без букв и цифр %j даёт ошибку", (title) => {
  expect(() => slugify(title)).toThrow(/^(?!not implemented$).+/);
});
