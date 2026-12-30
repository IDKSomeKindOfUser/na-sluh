import Link from "next/link";
import type { HomeEntry } from "@/home/types";

const RAYS = Array.from({ length: 17 }, (_, index) => index * 10);
const RINGS = [219, 242, 269, 299];

export function MissingCover() {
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

export function Cover({ entry }: { entry: Pick<HomeEntry, "cover"> }) {
  if (entry.cover === null) return <MissingCover />;
  const { src, width, height } = entry.cover;
  return (
    // biome-ignore lint/performance/noImgElement: covers are static WebP files sized in the database
    <img src={src} width={width} height={height} alt="" />
  );
}

export function Art({ entry }: { entry: HomeEntry }) {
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
  return (
    <Link
      className={className}
      href={`/item/${entry.slug}`}
      aria-label={`Подробнее о «${entry.title}»`}
      tabIndex={-1}
    >
      <svg className="rings" aria-hidden="true" viewBox="0 0 600 600">
        {RINGS.map((radius) => (
          <circle key={radius} cx="300" cy="300" r={radius} />
        ))}
      </svg>
      <span className="record" />
      <span className="sleeve">
        <Cover entry={entry} />
      </span>
    </Link>
  );
}
