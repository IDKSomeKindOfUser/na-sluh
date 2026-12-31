import { KIND_LABELS } from "@/home/format";
import type { Lang } from "./lang";

// Strings of the covers and cards, which are drawn both on the server and in the browser.
// The dictionaries take them from here, so each text is written once.
const ru = {
  kinds: KIND_LABELS,
  allCatalog: "Весь каталог",
  detailsAria: (title: string) => `Подробнее о «${title}»`,
  noCover: "Без обложки",
};

const en: typeof ru = {
  kinds: {
    podcast: "Podcast",
    youtube: "YouTube channel",
    audiobook: "Audiobook",
    audio_drama: "Audio drama",
  },
  allCatalog: "Full catalog",
  detailsAria: (title: string) => `More about “${title}”`,
  noCover: "No cover",
};

export const SHARED = { ru, en };

export function sharedTexts(lang: Lang): typeof ru {
  return SHARED[lang];
}
