import type { Lang } from "./lang";

// Topic names come from legacy.ts: client code gets the name, never the import.
export const TOPIC_ID_BY_NAME: Record<string, string> = {
  Игры: "games",
  Кино: "film",
  AI: "ai",
  "Искусственный интеллект": "ai",
  Наука: "sci",
  История: "hist",
  Бизнес: "biz",
  Художка: "fic",
  Проза: "fic",
  Детективы: "detective",
  Детектив: "detective",
  "Фантастика и фэнтези": "fantasy",
  Классика: "classic",
  Психология: "psychology",
  Здоровье: "health",
  Путешествия: "travel",
  Языки: "languages",
  Детское: "kids",
  Детям: "kids",
  Культура: "culture",
};

const TOPIC_NAME_BY_ID_EN: Record<string, string> = {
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

const SOURCE_NAME_EN: Record<string, string> = {
  "Яндекс Книги": "Yandex Books",
  "Яндекс Музыка": "Yandex Music",
  Литрес: "Litres",
  Кинопоиск: "Kinopoisk",
  "Либо/Либо": "Libo/Libo",
  Акнига: "Akniga",
  Звук: "Zvuk",
  Радио: "Radio",
};

const CYRILLIC = /[а-яё]/i;

export function topicName(lang: Lang, name: string): { text: string; lang?: "ru" } {
  if (lang === "ru") return { text: name };
  const id = TOPIC_ID_BY_NAME[name];
  const translated = id === undefined ? undefined : TOPIC_NAME_BY_ID_EN[id];
  if (translated !== undefined) return { text: translated };
  if (CYRILLIC.test(name)) return { text: name, lang: "ru" };
  return { text: name };
}

export function sourceName(lang: Lang, name: string): { text: string; lang?: "ru" } {
  if (lang === "ru") return { text: name };
  const translated = SOURCE_NAME_EN[name];
  if (translated !== undefined) return { text: translated };
  if (CYRILLIC.test(name)) return { text: name, lang: "ru" };
  return { text: name };
}
