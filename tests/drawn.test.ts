import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { DrawnCover } from "@/components/signs";
import { caption, entryColor, hash, palette, textWidth } from "@/home/drawn";
import { inkFor } from "@/home/format";

const TITLES = [
  "Кровь, пот и пиксели",
  "Нажми Reset",
  "Искусство геймдизайна",
  "Как делается кино",
  "Запечатлённое время",
  "История на миллион долларов",
  "Я, робот",
  "Искусственный интеллект. Этапы. Угрозы. Стратегии",
  "Глубокое обучение",
  "Краткая история времени",
  "Занимательная химия",
  "Эгоистичный ген",
  "История государства Российского",
  "Осень Средневековья",
  "Вчерашний мир",
  "От хорошего к великому",
  "Доставляя счастье",
  "Стратегия голубого океана",
  "Дом, в котором…",
  "Письмовник",
  "Жизнь насекомых",
  "Собака Баскервилей",
  "Убийство в «Восточном экспрессе»",
  "Лунный камень",
  "Солярис",
  "Властелин колец",
  "Марсианские хроники",
  "Мёртвые души",
  "Война и мир",
  "Преступление и наказание",
  "Думай медленно… решай быстро",
  "Человек, который принял жену за шляпу",
  "Эмоциональный интеллект",
  "Очаровательный кишечник",
  "Почему мы спим",
  "Вся правда о лекарствах",
  "В диких условиях",
  "Одноэтажная Америка",
  "Путешествие на «Кон-Тики»",
  "Слово живое и мёртвое",
  "Язык как инстинкт",
  "От двух до пяти",
  "Винни-Пух и все-все-все",
  "Конёк-Горбунок",
  "Мэри Поппинс",
];

function checkCaption(title: string) {
  const { lines, size } = caption(title);
  expect(lines.length).toBeGreaterThanOrEqual(1);
  expect(lines.length).toBeLessThanOrEqual(2);
  for (const line of lines) {
    expect(line.trim().length).toBeGreaterThan(0);
    expect(textWidth(line) * size).toBeLessThanOrEqual(182 + 1e-9);
  }
}

test("same slug gives the same cover", () => {
  const props = { slug: "istoriya-gosudarstva", title: "История государства", topic: "История" };
  expect(hash(props.slug)).toBe(hash(props.slug));
  const first = renderToStaticMarkup(createElement(DrawnCover, props));
  expect(renderToStaticMarkup(createElement(DrawnCover, props))).toBe(first);
});

test("captions of all 45 titles fit the plate", () => {
  for (const title of TITLES) checkCaption(title);
  const long = "Очень длинное название книги ".repeat(9).slice(0, 200);
  expect(long).toHaveLength(200);
  for (const title of [
    "Ж".repeat(40),
    long,
    `"Двойные" и «ёлочки», 'одинарные'`,
    "<b>Жирный</b>",
  ]) {
    checkCaption(title);
  }
});

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (channels[0] ?? 0) + 0.7152 * (channels[1] ?? 0) + 0.0722 * (channels[2] ?? 0);
}

test("every palette colour is readable with inkFor", () => {
  for (const color of palette.flat()) {
    const background = luminance(color);
    const ink = luminance(inkFor(color));
    const ratio = (Math.max(background, ink) + 0.05) / (Math.min(background, ink) + 0.05);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  }
});

test("entryColor keeps the record colour and fills a missing one by slug", () => {
  expect(entryColor({ slug: "a", color: "#123456" })).toBe("#123456");
  const first = entryColor({ slug: "a", color: null });
  expect(first).toBe(entryColor({ slug: "a", color: null }));
  expect(palette.flat()).toContain(first);
});
