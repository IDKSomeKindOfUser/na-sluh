import type { Kind } from "@/home/types";
import type { Lang } from "@/i18n/lang";

export const DEFAULT_COLOR = "#086775";

export const KIND_LABELS: Record<Kind, string> = {
  podcast: "Подкаст",
  youtube: "YouTube на слух",
  audiobook: "Аудиокнига",
  audio_drama: "Аудиоспектакль",
};

function linear(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(color: string): number {
  const hex = color.slice(1);
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

export function inkFor(color: string): "#ffffff" | "#111111" | "#000000" {
  const light = luminance(color);
  if (1.05 / (light + 0.05) >= 4.5) return "#ffffff";
  if ((light + 0.05) / (luminance("#111111") + 0.05) >= 4.5) return "#111111";
  return "#000000";
}

export function formatDuration(minutes: number, lang: Lang = "ru"): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (lang === "en") {
    if (hours === 0) return `${rest} min`;
    if (rest === 0) return `${hours} h`;
    return `${hours} h ${rest} min`;
  }
  if (hours === 0) return `${rest} мин`;
  if (rest === 0) return `${hours} ч`;
  return `${hours} ч ${rest} мин`;
}

export function formatEpisodeDuration(seconds: number, lang: Lang = "ru"): string {
  return formatDuration(Math.max(1, Math.round(seconds / 60)), lang);
}

export function titleSize(title: string): "" | "long" | "longer" {
  const words = title.split(" ");
  if (title.length > 25 || words.some((word) => word.length > 12)) return "longer";
  if (title.length > 16 || words.some((word) => word.length > 9)) return "long";
  return "";
}
