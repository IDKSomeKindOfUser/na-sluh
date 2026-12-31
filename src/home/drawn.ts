import type { HomeEntry } from "@/home/types";

/** FNV-1a with a final mix: the same slug always gives the same cover. */
export function hash(slug: string): number {
  let value = 2166136261;
  for (const char of slug) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  return (value ^ (value >>> 15)) >>> 0;
}

// Each pair is a light and a dark print of the same colour.
export const palette = [
  ["#f5bc7b", "#9d3e2d"],
  ["#f5d166", "#943c35"],
  ["#cdded0", "#255642"],
  ["#f6ae86", "#a83b1c"],
  ["#deb6dc", "#743466"],
  ["#bce3d6", "#006e64"],
  ["#d0d5f8", "#394984"],
  ["#b7dca3", "#345d39"],
  ["#edb7ab", "#8b394c"],
  ["#f6d880", "#26365f"],
  ["#9cd9ec", "#214f85"],
  ["#d1e4a0", "#52264f"],
  ["#dadf8d", "#506422"],
  ["#ffb4c6", "#9f244b"],
  ["#ffc176", "#324a83"],
  ["#b2ccf2", "#2f4184"],
  ["#e1c4a4", "#6f4439"],
  ["#f2ba7e", "#00635f"],
  ["#a9ddd7", "#006065"],
  ["#e2cbf7", "#4b3483"],
  ["#a6dbd5", "#1f3665"],
  ["#ffd194", "#ac3c2a"],
  ["#b1d6b3", "#3b6649"],
  ["#d9d3ad", "#704b25"],
  ["#f4af9d", "#7d2a44"],
  ["#c8b7ed", "#593e86"],
  ["#eadc7c", "#705719"],
  ["#b4ddcb", "#00564b"],
  ["#e1c2a3", "#653936"],
  ["#accedf", "#25546c"],
  ["#ecb4c8", "#893055"],
  ["#d1dd9b", "#595f25"],
] as const;

/** The palette colour of a record without its own colour, chosen by slug. */
export function paletteColor(slug: string): string {
  const seed = hash(slug);
  const pair = palette[(seed >>> 27) % palette.length] ?? palette[0];
  return pair[((seed >>> 12) ^ (seed >>> 5)) & 1] ?? pair[0];
}

/** The colour of a record: its own, or the palette colour of its slug. */
export function entryColor(entry: Pick<HomeEntry, "slug" | "color">): string {
  return entry.color ?? paletteColor(entry.slug);
}

/** Estimate uppercase advances in em. Keep native glyph widths in the SVG. */
export function textWidth(text: string): number {
  let total = 0;
  for (const char of text) {
    total += /[ЖШЩЮМЫФW…]/.test(char)
      ? 1.12
      : /[ .,:!I]/.test(char)
        ? 0.4
        : /[А-ЯЁA-Z0-9]/.test(char)
          ? 0.84
          : 1.15;
  }
  return total;
}

export interface Caption {
  lines: string[];
  size: number;
}

/** Splits an uppercase title into at most two lines that fit the plate. */
export function caption(title: string): Caption {
  const name = title.trim().replace(/\s+/g, " ").toUpperCase();
  const limit = 182 / 13;
  let lines = [name];
  if (textWidth(name) > 182 / 16) {
    const words = name.split(" ");
    let first = "";
    let best = Number.POSITIVE_INFINITY;
    for (let i = 0; i < words.length; i++) {
      first = `${first} ${words[i] ?? ""}`.trim();
      if (textWidth(first) > limit) break;
      const second = words.slice(i + 1).join(" ");
      const longest = Math.max(textWidth(first), textWidth(second));
      if (longest <= limit && longest < best) {
        best = longest;
        lines = second ? [first, second] : [first];
      }
    }
    if (best === Number.POSITIVE_INFINITY) {
      lines = [""];
      for (const word of words) {
        let next = `${lines[lines.length - 1] ?? ""} ${word}`.trim();
        if (lines.length === 1 && lines[0] && textWidth(next) > limit) {
          lines.push("");
          next = word;
        }
        if (textWidth(`${next}…`) > limit && (lines.length === 2 || textWidth(next) > limit)) {
          if (!lines[lines.length - 1]) {
            for (const char of word) {
              const last = lines[lines.length - 1] ?? "";
              if (textWidth(`${last}${char}…`) > limit) break;
              lines[lines.length - 1] = `${last}${char}`;
            }
          }
          lines[lines.length - 1] = `${lines[lines.length - 1] ?? ""}…`;
          break;
        }
        lines[lines.length - 1] = next;
      }
    }
  }
  const size = Math.min(
    lines.length === 1 ? 18 : 16,
    Math.floor(182 / Math.max(...lines.map(textWidth))),
  );
  return { lines, size };
}
