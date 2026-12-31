import type { HomeEntry } from "@/home/types";
import { type Lang, localPath } from "@/i18n/lang";
import { FlyingCover } from "./flying-cover";
import { PendingLink } from "./pending-link";
import { DrawnCover } from "./signs";

const RINGS = [219, 242, 269, 299];

export function Cover({
  entry,
  loading,
}: {
  entry: Pick<HomeEntry, "cover" | "slug" | "title" | "topic">;
  loading?: "lazy" | "eager";
}) {
  if (entry.cover === null) {
    return <DrawnCover slug={entry.slug} title={entry.title} topic={entry.topic} />;
  }
  const { src, width, height } = entry.cover;
  return (
    // biome-ignore lint/performance/noImgElement: covers are static WebP files sized in the database
    <img
      src={src}
      width={width}
      height={height}
      alt=""
      loading={loading}
      // Only the one large cover of a page names no loading: it goes ahead of everything else.
      fetchPriority={loading === undefined ? "high" : "low"}
    />
  );
}

export function Art({
  entry,
  lang,
  linked = true,
}: {
  entry: Pick<HomeEntry, "slug" | "title" | "topic" | "cover">;
  lang: Lang;
  linked?: boolean;
}) {
  const cover = entry.cover;
  const shape =
    cover === null
      ? ""
      : cover.width > cover.height
        ? "wide"
        : cover.width < cover.height
          ? "portrait"
          : "";
  const className = shape === "" ? "art" : `art ${shape}`;
  const content = (
    <>
      <svg className="rings" aria-hidden="true" viewBox="0 0 600 600">
        {RINGS.map((radius) => (
          <circle key={radius} cx="300" cy="300" r={radius} />
        ))}
      </svg>
      <span className="record">
        <span className="disc" />
      </span>
      <FlyingCover slug={entry.slug}>
        <span className="sleeve">
          <Cover entry={entry} />
        </span>
      </FlyingCover>
    </>
  );
  if (!linked) return <div className={className}>{content}</div>;
  return (
    <PendingLink
      className={className}
      href={localPath(lang, `/item/${entry.slug}`)}
      aria-label={`Подробнее о «${entry.title}»`}
      tabIndex={-1}
    >
      {content}
    </PendingLink>
  );
}
