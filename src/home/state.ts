import { ACTIVITIES, TIME_MINUTES } from "@/home/recommend";
import type { Activity, HomeState } from "@/home/types";
import { type Lang, localPath } from "@/i18n/lang";

const DEFAULT_ACTIVITY: Activity = "cook";
const DEFAULT_TIME = 1;
const SLUG_PATTERN = /^[a-z0-9-]{1,200}$/;

function single(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function parseState(params: Record<string, string | string[] | undefined>): HomeState {
  const activity = ACTIVITIES.find((item) => item.id === single(params.do))?.id ?? DEFAULT_ACTIVITY;

  const timeValue = single(params.time);
  const timeIndex = TIME_MINUTES.findIndex((minutes) => String(minutes) === timeValue);
  const time = timeIndex >= 0 ? timeIndex : DEFAULT_TIME;

  const pieces = single(params.pieces) === "1";

  const pick = single(params.pick);
  const slug = pick !== undefined && SLUG_PATTERN.test(pick) ? pick : null;

  return { activity, time, pieces, slug };
}

export function stateHref(state: HomeState, lang: Lang = "ru"): string {
  const parts: string[] = [];
  if (state.activity !== DEFAULT_ACTIVITY) parts.push(`do=${state.activity}`);
  if (state.time !== DEFAULT_TIME) {
    const minutes = TIME_MINUTES[state.time];
    if (minutes !== undefined) parts.push(`time=${minutes}`);
  }
  if (state.pieces) parts.push("pieces=1");
  if (state.slug !== null) parts.push(`pick=${state.slug}`);
  return localPath(lang, parts.length === 0 ? "/" : `/?${parts.join("&")}`);
}
