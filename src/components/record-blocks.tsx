import Link from "next/link";
import type { CSSProperties } from "react";
import { DEFAULT_COLOR, formatDuration, inkFor, KIND_LABELS } from "@/home/format";
import type { HomeEntry } from "@/home/types";
import { Cover } from "./cover";
import { ArrowIcon } from "./icons";

function RecordCard({ entry }: { entry: HomeEntry }) {
  const bg = entry.color ?? DEFAULT_COLOR;
  const duration = entry.link.durationMinutes;
  return (
    <Link
      className="block"
      href={`/item/${entry.slug}`}
      style={{ "--bg": bg, "--ink": inkFor(bg) } as CSSProperties}
    >
      <div className="thumb">
        <Cover entry={entry} loading="lazy" />
      </div>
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
    </Link>
  );
}

export function RecordPatch({ entries }: { entries: HomeEntry[] }) {
  return (
    <div className="patch">
      {entries.map((entry) => (
        <RecordCard key={entry.id} entry={entry} />
      ))}
    </div>
  );
}

export function RecordBlocks({ heading, entries }: { heading: string; entries: HomeEntry[] }) {
  return (
    <section className="more">
      <div className="section-head wrap">
        <h2>{heading}</h2>
        <Link className="link" href="/catalog">
          Весь каталог
          <ArrowIcon />
        </Link>
      </div>
      <RecordPatch entries={entries} />
    </section>
  );
}
