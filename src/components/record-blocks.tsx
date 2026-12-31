import type { CSSProperties } from "react";
import { entryColor } from "@/home/drawn";
import { formatDuration, inkFor, KIND_LABELS } from "@/home/format";
import type { HomeEntry } from "@/home/types";
import { Cover } from "./cover";
import { FlyingCover } from "./flying-cover";
import { ArrowIcon } from "./icons";
import { PendingLink } from "./pending-link";

export function RecordCard({
  entry,
  neighbour,
  loading,
}: {
  entry: HomeEntry;
  neighbour: HomeEntry;
  loading: "lazy" | "eager";
}) {
  const bg = entryColor(entry);
  const next = entryColor(neighbour);
  const duration = entry.link.durationMinutes;
  return (
    <PendingLink
      className="block"
      href={`/item/${entry.slug}`}
      style={{ "--bg": bg, "--ink": inkFor(bg), "--neighbour": next } as CSSProperties}
    >
      <FlyingCover slug={entry.slug}>
        <div className="thumb">
          <span className="record" aria-hidden="true">
            <span className="disc" />
          </span>
          <Cover entry={entry} loading={loading} />
        </div>
      </FlyingCover>
      <div>
        <h3>{entry.title}</h3>
        <p>
          {KIND_LABELS[entry.kind]}
          {duration !== null ? (
            <>
              {" · "}
              <span className="nowrap">{formatDuration(duration)}</span>
            </>
          ) : null}
        </p>
      </div>
    </PendingLink>
  );
}

/** `seen` is how many cards the first screen shows: their covers do not wait for the layout. */
export function RecordPatch({
  entries,
  className,
  seen = 0,
}: {
  entries: HomeEntry[];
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
        />
      ))}
    </div>
  );
}

export function RecordBlocks({
  heading,
  entries,
  seen,
}: {
  heading: string;
  entries: HomeEntry[];
  seen?: number;
}) {
  return (
    <section className="more">
      <div className="section-head wrap">
        <h2>{heading}</h2>
        <PendingLink className="link" href="/catalog">
          Весь каталог
          <ArrowIcon />
        </PendingLink>
      </div>
      <RecordPatch entries={entries} seen={seen} />
    </section>
  );
}
