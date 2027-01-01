import type { Lang } from "./lang";
import { sourceName } from "./topics";

type RussianPlace = { preposition: "на"; name: string };

/**
 * Russian forms of every platform name the site can meet in data/ and src/.
 * Names after «на» stand in the prepositional case; indeclinable names and domains keep their form.
 * «Либо/Либо» is a studio rather than a platform, so it is named as a site.
 */
const RU_SOURCE_FORMS: Record<string, RussianPlace> = {
  "2droida.ru": { preposition: "на", name: "2droida.ru" },
  Audible: { preposition: "на", name: "Audible" },
  Castbox: { preposition: "на", name: "Castbox" },
  LibriVox: { preposition: "на", name: "LibriVox" },
  Mave: { preposition: "на", name: "Mave" },
  Podster: { preposition: "на", name: "Podster" },
  Spotify: { preposition: "на", name: "Spotify" },
  YouTube: { preposition: "на", name: "YouTube" },
  akniga: { preposition: "на", name: "akniga" },
  "alexyar.by": { preposition: "на", name: "alexyar.by" },
  "archaeology.pinecast.co": { preposition: "на", name: "archaeology.pinecast.co" },
  "b17.ru": { preposition: "на", name: "b17.ru" },
  "civilizations.pinecast.co": { preposition: "на", name: "civilizations.pinecast.co" },
  "cleverrussia.ru": { preposition: "на", name: "cleverrussia.ru" },
  "echofm.online": { preposition: "на", name: "echofm.online" },
  "edtim.live": { preposition: "на", name: "edtim.live" },
  "filmeks.ru": { preposition: "на", name: "filmeks.ru" },
  "guru.nes.ru": { preposition: "на", name: "guru.nes.ru" },
  "hugo-nebula.transistor.fm": { preposition: "на", name: "hugo-nebula.transistor.fm" },
  "itradio.su": { preposition: "на", name: "itradio.su" },
  knigavuhe: { preposition: "на", name: "knigavuhe" },
  "literatura-za-10-minut.simplecast.com": {
    preposition: "на",
    name: "literatura-za-10-minut.simplecast.com",
  },
  "mymentalhelp.com": { preposition: "на", name: "mymentalhelp.com" },
  "olegberg.com": { preposition: "на", name: "olegberg.com" },
  "podcast.omskzdes.ru": { preposition: "на", name: "podcast.omskzdes.ru" },
  "podcasters.spotify.com": { preposition: "на", name: "podcasters.spotify.com" },
  "radiokp.ru": { preposition: "на", name: "radiokp.ru" },
  "redbarn.ru": { preposition: "на", name: "redbarn.ru" },
  "scalped.media": { preposition: "на", name: "scalped.media" },
  "studiaev.com": { preposition: "на", name: "studiaev.com" },
  "techlifepodcast.com": { preposition: "на", name: "techlifepodcast.com" },
  "votvot.rferl.org": { preposition: "на", name: "votvot.rferl.org" },
  "whyarewestillalive.transistor.fm": {
    preposition: "на",
    name: "whyarewestillalive.transistor.fm",
  },
  "zhenskiy-forum.ru": { preposition: "на", name: "zhenskiy-forum.ru" },
  Кинопоиск: { preposition: "на", name: "Кинопоиске" },
  "Либо/Либо": { preposition: "на", name: "сайте «Либо/Либо»" },
  Литрес: { preposition: "на", name: "Литресе" },
  "Яндекс Книги": { preposition: "на", name: "Яндекс Книгах" },
  "Яндекс Музыка": { preposition: "на", name: "Яндекс Музыке" },
  // Old names met in tests and one-time imports.
  Акнига: { preposition: "на", name: "Акниге" },
  Звук: { preposition: "на", name: "Звуке" },
  Радио: { preposition: "на", name: "Радио" },
};

const CYRILLIC = /[а-яё]/i;

function russianPlace(source: string): RussianPlace {
  const name = source.trim();
  const known = RU_SOURCE_FORMS[name];
  if (known !== undefined) return known;
  // An unknown Russian name cannot be declined safely, so name it as a site.
  if (CYRILLIC.test(name)) return { preposition: "на", name: `сайте «${name}»` };
  return { preposition: "на", name };
}

function isYouTube(source: string): boolean {
  return source.trim().toLowerCase() === "youtube";
}

/** Lowercase phrase with a preposition: «на YouTube», «на Яндекс Музыке», «on Yandex Music». */
export function sourcePlace(lang: Lang, source: string): string {
  if (lang === "en") return `on ${sourceName(lang, source).text}`;
  const place = russianPlace(source);
  return `${place.preposition} ${place.name}`;
}

/** Language of the platform name when an English page has no English name for it. */
export function sourceLabelLang(lang: Lang, source: string): "ru" | undefined {
  return lang === "en" ? sourceName(lang, source).lang : undefined;
}

function capitalize(text: string): string {
  return `${text.slice(0, 1).toUpperCase()}${text.slice(1)}`;
}

/** Button that opens the record on another platform: «Слушать на YouTube», «Открыть на akniga». */
export function sourceButtonLabel(lang: Lang, source: string): string {
  if (lang === "en") return `${isYouTube(source) ? "Listen" : "Open"} ${sourcePlace(lang, source)}`;
  return `${isYouTube(source) ? "Слушать" : "Открыть"} ${sourcePlace(lang, source)}`;
}

/** Card line for a record that opens on another platform: «На YouTube», «На akniga». */
export function sourceCardLabel(lang: Lang, source: string): string {
  return capitalize(sourcePlace(lang, source));
}
