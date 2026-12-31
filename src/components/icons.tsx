import type { Activity } from "@/home/types";

export function LogoIcon() {
  return (
    <svg aria-hidden="true" className="i-logo" viewBox="0 0 40 40">
      <g className="nod">
        <g className="hop">
          <path d="M5 24v-4a15 15 0 0 1 30 0v5M6 17c3-10 15-15 24-8" />
          <g className="cup">
            <rect
              x="4"
              y="20"
              width="8"
              height="12"
              rx="3"
              transform="rotate(-12 8 26)"
              className="paint"
            />
          </g>
          <g className="cup">
            <rect
              x="28"
              y="20"
              width="8"
              height="12"
              rx="3"
              transform="rotate(12 32 26)"
              className="paint"
            />
          </g>
          <path d="M11 31c2 6 13 6 13 1 0-4-7-2-5 2 1 2 4 3 6 3" />
        </g>
      </g>
      <circle className="wave" cx="20" cy="21" r="20" />
      <circle className="wave" cx="20" cy="21" r="20" />
    </svg>
  );
}

export function CatalogueIcon() {
  return (
    <svg aria-hidden="true" className="i-catalogue" viewBox="0 0 24 24">
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </svg>
  );
}

export function BookmarkIcon() {
  return (
    <svg aria-hidden="true" className="i-bookmark" viewBox="0 0 24 24">
      <g className="ribbon">
        <path d="M6 15V4h12v11" />
        <g className="tail">
          <path d="M6 15v5l6-4 6 4v-5" />
        </g>
        <g className="pour">
          <path d="M6 4h12v11H6Z" />
          <g className="tail">
            <path d="M6 14h12v6l-6-4-6 4Z" />
          </g>
        </g>
      </g>
      <path className="dash" d="M4 10 1 8" />
      <path className="dash" d="M20 9l3-2" />
      <path className="dash" d="M20 13l3 1" />
    </svg>
  );
}

export function DoneIcon() {
  return (
    <svg aria-hidden="true" className="i-done" viewBox="0 0 24 24">
      <circle className="echo" cx="12" cy="12" r="9" />
      <circle className="disc" cx="12" cy="12" r="9" />
      <g className="spin">
        <circle cx="12" cy="12" r="9" />
        <path className="glint" d="M7.5 4.2A9 9 0 0 1 13 3.06" />
      </g>
      <path className="check" d="m8 12 3 3 5-6" />
    </svg>
  );
}

export function BackIcon() {
  return (
    <svg aria-hidden="true" className="i-back" viewBox="0 0 24 24">
      <path d="M20 12H4m7-7-7 7 7 7" />
    </svg>
  );
}

export function DownIcon() {
  return (
    <svg aria-hidden="true" className="i-down" viewBox="0 0 24 24">
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function SearchIcon() {
  return (
    <svg aria-hidden="true" className="i-search" viewBox="0 0 24 24">
      <circle cx="10.5" cy="10.5" r="7" />
      <path d="m16 16 5 5" />
    </svg>
  );
}

export function ArrowIcon() {
  return (
    <svg aria-hidden="true" className="i-arrow" viewBox="0 0 24 24">
      <path d="M4 12h16m-7-7 7 7-7 7" />
    </svg>
  );
}

export function OutIcon() {
  return (
    <svg aria-hidden="true" className="i-out" viewBox="0 0 24 24">
      <path d="M5 19 19 5M6 5h13v13" />
    </svg>
  );
}

export function SoundIcon() {
  return (
    <svg aria-hidden="true" className="i-sound" viewBox="0 0 24 24">
      <path d="M2 10v4m5-9v14m5-17v20m5-15v10m5-7v4" />
    </svg>
  );
}

export function PlayIcon() {
  return (
    <svg aria-hidden="true" className="i-play" viewBox="0 0 24 24">
      <path
        d="M6 4.8q0-2 2-1l12 7.3q1.5.9 0 1.8L8 20.2q-2 1-2-1Z"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}

export function PauseIcon() {
  return (
    <svg aria-hidden="true" className="i-play i-pause" viewBox="0 0 24 24">
      <path d="M5 3h5v18H5zM14 3h5v18h-5z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function ShuffleIcon() {
  return (
    <svg aria-hidden="true" className="i-shuffle" viewBox="0 0 24 24">
      <path className="lane" d="M3 6h2c6 0 8 12 14 12h2m-3-3 3 3-3 3" />
      <path className="lane" d="M3 18h2c2 0 3-1 5-3.5M14 9c2-2.5 3-3 5-3h2m-3-3 3 3-3 3" />
    </svg>
  );
}

function TrainDrawing() {
  return (
    <>
      <g className="bar">
        <g transform="rotate(-22 24 24)">
          <path className="paint" d="M5 20h5v9H5zM38 20h5v9h-5z" />
          <path d="M16 21h16v7H16zM20 23v3m4-3v3m4-3v3" />
          <rect x="9" y="12" width="8" height="25" rx="3" className="paint" />
          <rect x="31" y="12" width="8" height="25" rx="3" className="paint" />
          <path d="M12 16v5m22-5v5M2 24h3m38 0h3" />
        </g>
      </g>
      <path className="strain" d="m22 13-2-5m6 4 1-5m-8 9-5-3" />
    </>
  );
}

function CookDrawing() {
  return (
    <>
      <path className="paint" d="M9 22h30l-2 14q-.6 5-6 5H17q-5 0-6-5Z" />
      <path d="M10 26H5c-4 0-2 6 1 6h4m28-6h5c4 0 2 6-1 6h-4M15 27l1 7" />
      <g className="lid">
        <g transform="rotate(-9 24 18)">
          <path className="paint" d="M7 19c4-10 30-10 34 0Z" />
          <path d="M21 12c-4-7 10-7 6 0M6 19h36" />
        </g>
      </g>
      <path className="steam" d="M13 11c-4-3 3-4 0-8m22 6c-3-3 3-4 1-7" />
    </>
  );
}

function CleanDrawing() {
  return (
    <>
      <g className="bottle">
        <g transform="rotate(12 21 24)">
          <path d="M12 7h15l6 2v5H23v5h-8v-6l-4-2z" />
          <path className="trigger" d="M26 14q1 6 5 7" />
          <path className="paint" d="M15 19h8l1 6q6 5 5 14 0 4-4 4H12q-4 0-4-4 0-10 6-15Z" />
          <path d="M12 32h13m-13 6h8M29 9v5" />
        </g>
      </g>
      <path className="puff" d="M40 14h4m-5-4 3-2m-3 10 3 2" />
      <path d="M34 30q4 0 5-6 0 6 5 6-5 1-5 6-1-5-5-6Z" />
    </>
  );
}

function WorkDrawing() {
  return (
    <>
      <rect x="5" y="6" width="38" height="28" rx="4" />
      <rect x="9" y="10" width="30" height="19" rx="1" className="paint" />
      <path d="M19 35v4l-5 2v1h20v-1l-5-2v-4M14 16l3-3m-3 8 7-7" />
      <circle className="click-ring" cx="25" cy="16" r="6" />
      <path className="cursor" d="m26 17 1 9 2-3 3 3 2-2-3-3 3-1z" fill="#fff9e9" />
    </>
  );
}

function SleepDrawing() {
  return (
    <>
      <g className="moon">
        <path className="paint" d="M28 5A18 18 0 1 0 42 30C26 38 14 16 28 5Z" />
        <path d="M13 24q2 3 5 1m-6 4 2-1M18 33q4 4 8-1" />
      </g>
      <path className="star" d="M31 13q6 0 7-9 0 9 6 9-6 1-6 8-1-7-7-8Z" />
      <path className="star" d="M9 8v7m-3-3h6" />
      <path className="star" d="M28 23v4m-2-2h4" />
    </>
  );
}

export function ActivityDrawing({ activity }: { activity: Activity }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      {activity === "train" ? <TrainDrawing /> : null}
      {activity === "cook" ? <CookDrawing /> : null}
      {activity === "clean" ? <CleanDrawing /> : null}
      {activity === "work" ? <WorkDrawing /> : null}
      {activity === "sleep" ? <SleepDrawing /> : null}
    </svg>
  );
}
