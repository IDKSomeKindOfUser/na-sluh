import type { HomeEntry } from "@/home/types";
import { FlyingCover } from "./flying-cover";
import { PendingLink } from "./pending-link";

const RAYS = Array.from({ length: 17 }, (_, index) => index * 10);
const RINGS = [219, 242, 269, 299];

function MissingCover() {
  return (
    <svg className="missing" viewBox="0 0 200 200" role="img" aria-label="Без обложки">
      <path d="M0 94h200M0 99h200" opacity="0.3" />
      {RAYS.map((angle) => (
        <ellipse
          key={angle}
          cx="100"
          cy="95"
          rx="34"
          ry="76"
          transform={`rotate(${angle} 100 95)`}
        />
      ))}
      <circle cx="100" cy="95" r="6" fill="var(--accent)" stroke="none" />
    </svg>
  );
}

export function Cover({
  entry,
  loading,
}: {
  entry: Pick<HomeEntry, "cover">;
  loading?: "lazy" | "eager";
}) {
  if (entry.cover === null) return <MissingCover />;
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
  linked = true,
}: {
  entry: Pick<HomeEntry, "slug" | "title" | "cover">;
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
      href={`/item/${entry.slug}`}
      aria-label={`Подробнее о «${entry.title}»`}
      tabIndex={-1}
    >
      {content}
    </PendingLink>
  );
}
