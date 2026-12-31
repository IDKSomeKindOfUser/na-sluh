import type { activityEnum, kindEnum, sittingEnum } from "@/db/schema";

export type Activity = (typeof activityEnum.enumValues)[number];
export type Kind = (typeof kindEnum.enumValues)[number];
export type Sitting = (typeof sittingEnum.enumValues)[number];

/** A published record with its main link, ready to be sent to the browser. */
export interface HomeEntry {
  id: number;
  slug: string;
  title: string;
  author: string;
  note: string | null;
  kind: Kind;
  /** The topic name, not its id. */
  topic: string;
  activities: Activity[];
  sitting: Sitting | null;
  addedOn: string | null;
  cover: { src: string; width: number; height: number } | null;
  color: string | null;
  /** True when the record can be listened to on the site. */
  playable?: true;
  link: {
    url: string;
    /** The platform name. */
    source: string;
    paid: boolean;
    /** The address opens search results, not the recording. */
    isSearch: boolean;
    durationMinutes: number | null;
  };
}

/** What the visitor chose. It lives in the page address. */
export interface HomeState {
  activity: Activity;
  /** Position of the time slider, 0..5. */
  time: number;
  /** "Кусками": long recordings, whatever the slider says. */
  pieces: boolean;
  /** The record on screen, null for the first of the pool. */
  slug: string | null;
}
