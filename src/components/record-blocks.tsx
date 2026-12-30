import Link from "next/link";
import type { CSSProperties } from "react";
import { DEFAULT_COLOR, formatDuration, inkFor, KIND_LABELS } from "@/home/format";
import type { HomeEntry } from "@/home/types";
import { Cover } from "./cover";
import { ArrowIcon } from "./icons";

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
      <div className="patch">
        {entries.map((entry) => {
          const bg = entry.color ?? DEFAULT_COLOR;
          const duration = entry.link.durationMinutes;
          const meta =
            duration === null
              ? KIND_LABELS[entry.kind]
              : `${KIND_LABELS[entry.kind]} · ${formatDuration(duration)}`;
          return (
            <Link
              key={entry.id}
              className="block"
              href={`/item/${entry.slug}`}
              style={{ "--bg": bg, "--ink": inkFor(bg) } as CSSProperties}
            >
              <div className="thumb">
                <Cover entry={entry} />
              </div>
              <div>
                <h3>{entry.title}</h3>
                <p>{meta}</p>
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
