import type { CSSProperties } from "react";
import { DEFAULT_COLOR, formatDuration, inkFor, KIND_LABELS } from "@/home/format";
import type { HomeEntry } from "@/home/types";
import { Cover } from "./cover";
import { FlyingCover } from "./flying-cover";
import { ArrowIcon } from "./icons";
import { PendingLink } from "./pending-link";

function RecordCard({ entry, neighbour }: { entry: HomeEntry; neighbour: HomeEntry }) {
  const bg = entry.color ?? DEFAULT_COLOR;
  const next = neighbour.color ?? DEFAULT_COLOR;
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
          <Cover entry={entry} loading="lazy" />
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

export function RecordPatch({ entries, className }: { entries: HomeEntry[]; className?: string }) {
  return (
    <div className={className === undefined ? "patch" : `patch ${className}`}>
      {entries.map((entry, index) => (
        <RecordCard
          key={entry.id}
          entry={entry}
          neighbour={entries[(index + 1) % entries.length] ?? entry}
        />
      ))}
    </div>
  );
}

export function RecordBlocks({ heading, entries }: { heading: string; entries: HomeEntry[] }) {
  return (
    <section className="more">
      <div className="section-head wrap">
        <h2>{heading}</h2>
        <PendingLink className="link" href="/catalog">
          Весь каталог
          <ArrowIcon />
        </PendingLink>
      </div>
      <RecordPatch entries={entries} />
    </section>
  );
}
