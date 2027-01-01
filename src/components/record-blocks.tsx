import type { CSSProperties } from "react";
import { entryColor } from "@/home/drawn";
import { formatDuration, inkFor } from "@/home/format";
import type { HomeEntry } from "@/home/types";
import { type Lang, localPath } from "@/i18n/lang";
import { sharedTexts } from "@/i18n/shared";
import { sourceCardLabel, sourceLabelLang } from "@/i18n/sources";
import { Cover } from "./cover";
import { FlyingCover } from "./flying-cover";
import { ArrowIcon, OutIcon, PlayIcon } from "./icons";
import { PendingLink } from "./pending-link";

export function RecordCue({ entry, lang }: { entry: HomeEntry; lang: Lang }) {
  if (entry.playable === true) {
    return (
      <div className="cue">
        <PlayIcon />
        <span>
          {entry.kind === "podcast"
            ? sharedTexts(lang).listenEpisodesHere
            : sharedTexts(lang).listenHere}
        </span>
      </div>
    );
  }
  return (
    <div className="cue cue-on">
      <OutIcon />
      <span lang={sourceLabelLang(lang, entry.link.source)}>
        {sourceCardLabel(lang, entry.link.source)}
      </span>
    </div>
  );
}

export function RecordCard({
  entry,
  neighbour,
  loading,
  lang,
}: {
  entry: HomeEntry;
  neighbour: HomeEntry;
  loading: "lazy" | "eager";
  lang: Lang;
}) {
  const bg = entryColor(entry);
  const next = entryColor(neighbour);
  const duration = entry.link.durationMinutes;
  return (
    <PendingLink
      className="block"
      href={localPath(lang, `/item/${entry.slug}`)}
      style={{ "--bg": bg, "--ink": inkFor(bg), "--neighbour": next } as CSSProperties}
    >
      <FlyingCover slug={entry.slug}>
        <div className="thumb">
          <span className="record" aria-hidden="true">
            <span className="disc" />
          </span>
          <Cover entry={entry} loading={loading} lang={lang} />
        </div>
      </FlyingCover>
      <div>
        <h3 lang="ru">{entry.title}</h3>
        <p>
          {sharedTexts(lang).kinds[entry.kind]}
          {duration !== null ? (
            <>
              {" · "}
              <span className="nowrap">{formatDuration(duration, lang)}</span>
            </>
          ) : null}
        </p>
        <RecordCue entry={entry} lang={lang} />
      </div>
    </PendingLink>
  );
}

/** `seen` is how many cards the first screen shows: their covers do not wait for the layout. */
function RecordPatch({
  entries,
  lang,
  className,
  seen = 0,
}: {
  entries: HomeEntry[];
  lang: Lang;
  className?: string;
  seen?: number;
}) {
  return (
    <div className={className === undefined ? "patch" : `patch ${className}`}>
      {entries.map((entry, index) => (
        <RecordCard
          key={entry.id}
          entry={entry}
          neighbour={entries[(index + 1) % entries.length] ?? entry}
          loading={index < seen ? "eager" : "lazy"}
          lang={lang}
        />
      ))}
    </div>
  );
}

export function RecordBlocks({
  heading,
  entries,
  lang,
  seen,
}: {
  heading: string;
  entries: HomeEntry[];
  lang: Lang;
  seen?: number;
}) {
  return (
    <section className="more">
      <div className="section-head wrap">
        <h2>{heading}</h2>
        <PendingLink className="link" href={localPath(lang, "/catalog")}>
          {sharedTexts(lang).allCatalog}
          <ArrowIcon />
        </PendingLink>
      </div>
      <RecordPatch entries={entries} lang={lang} seen={seen} />
    </section>
  );
}
