import type { Track } from "@/player/state";

const TEETH =
  "M32 9 37 10 38 16 43 18 48 15 52 20 48 25 49 30 55 32 54 38 48 39 45 43 48 48 43 52 38 48 33 49 32 55 26 54 25 48 20 46 15 49 11 44 15 39 14 33 9 32 10 26 16 25 18 20 15 15 20 11 25 15 30 14Z";

/** Each part that turns is a whole picture: browsers move those without drawing them again. */
function Reel({ pencil = false }: { pencil?: boolean }) {
  return (
    <span className="reel">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="48" fill="#141412" />
        <circle cx="50" cy="50" r="44" stroke="#52514e" />
      </svg>
      <svg className="reel-pack" viewBox="0 0 100 100" aria-hidden="true">
        <g stroke="#473a30">
          <circle cx="50" cy="50" r="44" fill="#806851" />
          <circle cx="50" cy="50" r="40" />
          <circle cx="50" cy="50" r="36" />
          <circle cx="50" cy="50" r="32" />
        </g>
      </svg>
      <svg className="reel-wheel" viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="26" fill="#191916" />
        <path
          className="teeth"
          d={TEETH}
          transform="translate(18 18)"
          fill="var(--accent)"
          stroke="#141412"
        />
        <circle cx="50" cy="50" r="10" fill="#141412" />
        <circle cx="50" cy="36" r="2.3" fill="#141412" stroke="none" />
      </svg>
      {pencil ? (
        <svg className="reel-pencil" viewBox="0 0 100 100" aria-hidden="true">
          <g transform="translate(50 50)" stroke="#141412" strokeWidth="2.3">
            <path d="M0 0L-7-15V-68Q-7-72-3-72H3Q7-72 7-68V-15Z" fill="#fff9e9" />
            <path d="M-7-15V-61H7V-15L3-18 0-15-3-18Z" fill="var(--accent)" />
            <path d="M-2-58v36" stroke="#fff9e9" strokeWidth="2.2" />
            <path d="M-7-61v-7q0-5 5-5h4q5 0 5 5v7Z" fill="var(--accent)" />
            <path d="M-7-66H7V-59H-7Z" fill="#fff9e9" />
            <path d="M-2-5H2L0 0Z" fill="#141412" />
          </g>
        </svg>
      ) : null}
    </span>
  );
}

interface TapeProps {
  at: number;
  track: Track;
  current: boolean;
  /** What happens now, next to the name of the show. */
  note: string;
}

/** One cassette with its face and its spine. src/motion/deck.ts moves both. */
export function Tape({ at, track, current, note }: TapeProps) {
  return (
    <div className="tape" data-at={at} data-odd={at % 2 === 0 ? undefined : ""}>
      <div className="tape-face" aria-hidden={!current}>
        <Reel pencil />
        <div className="tape-label">
          {track.cover === undefined ? null : (
            // biome-ignore lint/performance/noImgElement: the same static file as on the page
            <img src={track.cover} alt="" width={48} height={48} />
          )}
          <div>
            <p className="tape-title" lang="ru">
              {track.title}
            </p>
            <p className="tape-show">
              <span lang="ru">{track.show}</span>
              {note === "" ? null : <span className="tape-note">{note}</span>}
            </p>
          </div>
        </div>
        <Reel />
      </div>
      <div className="tape-spine" aria-hidden="true">
        <b />
        <span lang="ru">{track.title}</span>
      </div>
    </div>
  );
}
