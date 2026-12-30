const CYRILLIC: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "h",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "sch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
};

/** Apostrophes and quotes disappear from a page address instead of splitting words. */
const DROPPED = /['’‘‚‛"“”„‟«»‹›`]/gu;

/** Makes a page address from a title: Latin letters, digits and single hyphens. */
export function slugify(title: string): string {
  let latin = "";
  for (const char of title.toLowerCase()) {
    const mapped = CYRILLIC[char];
    if (mapped !== undefined) {
      latin += mapped;
    } else {
      latin += char.normalize("NFD").replace(/\p{M}/gu, "");
    }
  }
  const words = latin
    .replace(DROPPED, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (words.length === 0) throw new Error(`Cannot make a slug from "${title}"`);
  return words.join("-");
}
