"use client";

import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DEFAULT_COLOR, inkFor } from "@/home/format";
import { useTexts } from "@/i18n/client";
import { createDeck, type DeckMotion } from "@/motion/deck";
import { kick, move } from "@/motion/moves";
import { keepScreenStill } from "@/motion/still";
import { close, next, setSleep, setSpeed, skip, toggle } from "@/player/player";
import { currentTrack, type SleepOption, SPEEDS } from "@/player/state";
import { firstStrip, moveStrip } from "@/player/strip";
import { formatClock } from "@/player/time";
import { usePlayer, useShown } from "@/player/use-player";
import { DeckClock } from "./deck-clock";
import { Tape } from "./deck-tape";
import { LogoIcon, OutIcon } from "./icons";
import { SelectField } from "./select-field";

const sleepOption = (value: string): SleepOption =>
  value === "15" || value === "30" || value === "45"
    ? (Number(value) as 15 | 30 | 45)
    : value === "end"
      ? "end"
      : "off";

export default function Deck() {
  const on = usePlayer(
    (state) => state.status !== "off" && currentTrack(state)?.videoId === undefined,
  );
  const [shown, setShown] = useState(on);
  if (on && !shown) setShown(true);
  return shown ? <OpenDeck onGone={() => setShown(false)} /> : null;
}

function OpenDeck({ onGone }: { onGone: () => void }) {
  const t = useTexts();
  const open = usePlayer(
    (state) => state.status !== "off" && currentTrack(state)?.videoId === undefined,
  );
  const status = useShown((state) => state.status);
  const queue = usePlayer((state) => state.queue);
  const index = usePlayer((state) => state.index);
  const asleep = useShown((state) => state.asleep);
  const speed = useShown((state) => state.speed);

  // The state is empty while the player leaves the screen, the cassettes stay till the end.
  const [strip, setStrip] = useState(() => firstStrip(queue, index));
  if (open && (strip.queue !== queue || strip.index !== index)) {
    setStrip(moveStrip(strip, queue, index));
  }
  const track = strip.tapes.find((tape) => tape.at === strip.goal)?.track ?? null;
  const last = strip.index + 1 >= strip.queue.length;
  const color = track?.color ?? DEFAULT_COLOR;

  const root = useRef<HTMLElement>(null);
  const motion = useRef<DeckMotion | null>(null);
  const start = useRef(strip.goal);
  const gone = useRef(onGone);
  gone.current = onGone;

  useLayoutEffect(() => {
    if (root.current === null) return;
    const deck = createDeck(root.current, start.current);
    motion.current = deck;
    return () => {
      deck.destroy();
      motion.current = null;
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: new cassettes have to be found and posed
  useLayoutEffect(() => motion.current?.collect(), [strip.tapes]);

  useLayoutEffect(() => {
    motion.current?.update({
      goal: strip.goal,
      playing: status === "playing",
      loading: status === "loading",
      failed: status === "failed",
      asleep,
      speed,
    });
  }, [strip.goal, status, asleep, speed]);

  // The page gets room for the player at once, so its end is never under it.
  useLayoutEffect(() => {
    if (!open) return;
    document.documentElement.dataset.deck = "";
    return () => {
      keepScreenStill();
      delete document.documentElement.dataset.deck;
    };
  }, [open]);

  useEffect(() => {
    if (open) motion.current?.stay();
    else motion.current?.leave(() => gone.current());
  }, [open]);

  const failed = status === "failed";
  const running = status === "playing" || status === "loading";
  const playName = failed ? t.deck.playAgain : running ? t.player.pause : t.player.play;
  const note = asleep ? t.deck.timerFired : status === "loading" ? t.player.loading : "";
  const said =
    track === null || !open ? (
      ""
    ) : failed ? (
      t.deck.sourceDown
    ) : asleep ? (
      t.deck.asleepSaid
    ) : status === "ended" ? (
      t.deck.episodeEnded
    ) : (
      <>
        {t.deck.playingTrack("")}
        <span lang="ru">{track.title}</span>
      </>
    );

  const jump = (by: number) => {
    motion.current?.push(by > 0);
    skip(by);
  };

  const leave = () => {
    if (root.current?.contains(document.activeElement)) {
      document.querySelector<HTMLElement>("#main")?.focus({ preventScroll: true });
    }
    close();
  };

  return (
    <section
      ref={root}
      className="deck"
      aria-label={t.player.region}
      inert={!open}
      style={{ "--bg": color, "--ink": inkFor(color) } as CSSProperties}
    >
      <Ticket />
      <div className="deck-bar">
        <div className="wrap deck-layout">
          <div className="deck-window">
            <div className="deck-bay">
              <div className="deck-spindles" aria-hidden="true">
                <i />
                <i />
              </div>
              {strip.tapes.map((tape) => (
                <Tape
                  key={`${tape.at}-${tape.track.id}`}
                  at={tape.at}
                  track={tape.track}
                  current={tape.at === strip.goal}
                  note={tape.at === strip.goal ? note : ""}
                />
              ))}
              <div className="deck-shutter" aria-hidden="true">
                <div className="deck-case">
                  <span className="deck-case-mark">
                    <LogoIcon />
                    {t.site.name}
                  </span>
                </div>
              </div>
              <svg className="deck-slack" viewBox="0 0 300 82" aria-hidden="true">
                {["#141412", "#a8754c"].map((stroke, i) => (
                  <path
                    key={stroke}
                    d="M12 4C18 98 133 81 138 43C143 0 73 37 119 62S272 94 283 4"
                    stroke={stroke}
                    strokeWidth={i === 0 ? 9 : 4}
                  />
                ))}
              </svg>
            </div>
            <DeckClock motion={motion} />
            {failed && track !== null ? (
              <p className="deck-trouble">
                <span>
                  <i>{t.deck.sourceDownLead}</i>
                  {t.deck.sourceDownRest}
                </span>
                <a className="link" href={track.pageUrl} target="_blank" rel="noopener noreferrer">
                  {t.deck.toSource}
                  <OutIcon />
                </a>
              </p>
            ) : null}
          </div>
          <div className="deck-pad">
            <Jump by={-15} name={t.player.back} disabled={failed} onPress={jump} />
            <button
              type="button"
              className="dk play"
              aria-label={playName}
              data-on={running ? "" : undefined}
              onClick={toggle}
            >
              <span className="cap">
                <span className="latch" />
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    className="solid"
                    d={
                      running
                        ? "M5 3h5v18H5zM14 3h5v18h-5z"
                        : "M5 3.8Q5 1 7.5 2.5L21 10.6Q23.5 12 21 13.5L7.5 21.5Q5 23 5 20Z"
                    }
                  />
                </svg>
                <span className="label">{playName}</span>
              </span>
            </button>
            <Jump by={30} name={t.player.forward} disabled={failed} onPress={jump} />
            <SpeedKey />
            <SleepKey />
          </div>
          <div className="deck-side">
            <button
              type="button"
              className="link deck-next"
              aria-label={t.player.nextEpisode}
              disabled={last}
              onClick={next}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 5v14l11-7zM18 5v14" fill="currentColor" strokeWidth="2.4" />
              </svg>
            </button>
            <button
              type="button"
              className="link deck-close"
              aria-label={t.player.close}
              onClick={leave}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M5 5l14 14M5 19 19 5" strokeWidth="2.4" />
              </svg>
            </button>
          </div>
        </div>
      </div>
      <output className="sr">{said}</output>
    </section>
  );
}

/** The bookmark that comes up from behind the player when the sleep timer has stopped it. */
function Ticket() {
  const t = useTexts();
  const stopped = usePlayer(({ asleep, position, duration }) => {
    if (!asleep) return null;
    return duration !== null && position >= duration - 1 ? "end" : Math.floor(position);
  });
  const [time, setTime] = useState<number | "end">(0);
  // It keeps the last time while it goes down.
  if (stopped !== null && stopped !== time) setTime(stopped);
  return (
    <div className="wrap deck-ticket-place" aria-hidden="true">
      <div className="deck-ticket">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 4h12v16l-6-4-6 4Z" />
        </svg>
        {time === "end" ? (
          t.deck.finished
        ) : (
          <>
            {t.deck.resumeAt("")}
            <b>{formatClock(time)}</b>
          </>
        )}
      </div>
    </div>
  );
}

interface JumpProps {
  by: number;
  name: string;
  disabled: boolean;
  onPress: (by: number) => void;
}

function Jump({ by, name, disabled, onPress }: JumpProps) {
  const t = useTexts();
  return (
    <button
      type="button"
      className={by < 0 ? "dk jump back15" : "dk jump"}
      aria-label={t.player.jumpAria(name, Math.abs(by))}
      disabled={disabled}
      onClick={() => onPress(by)}
    >
      <span className="cap">
        <svg viewBox="0 0 36 36" aria-hidden="true">
          <g className="turn">
            <path
              d="M7 11A13 13 0 1 1 5 20M7 4v7h7"
              transform={by < 0 ? undefined : "translate(36) scale(-1 1)"}
            />
          </g>
          <text x="18" y="23.5" textAnchor="middle">
            {Math.abs(by)}
          </text>
        </svg>
        <span className="label">{name}</span>
      </span>
    </button>
  );
}

function SpeedKey() {
  const t = useTexts();
  const speed = useShown((state) => state.speed);
  const rate = useRef<HTMLElement>(null);
  const options = SPEEDS.map((value) => ({
    value: String(value),
    label: t.format.speed(value),
  }));
  return (
    <SelectField
      name="speed"
      label={t.player.speed}
      value={String(speed)}
      options={options}
      onChange={(value) => {
        setSpeed(Number(value));
        if (rate.current !== null) kick(rate.current, { sx: 0.22, sy: 0.22 }, 620, 90);
      }}
      face={
        <>
          <b className="rate" ref={rate}>
            {t.format.speed(speed)}
          </b>
          <span className="label">{t.player.speed}</span>
        </>
      }
    />
  );
}

function SleepKey() {
  const t = useTexts();
  const sleep = useShown((state) => state.sleep);
  const options = [
    { value: "off", label: t.player.sleepOff },
    { value: "15", label: t.sleep.min15 },
    { value: "30", label: t.sleep.min30 },
    { value: "45", label: t.sleep.min45 },
    { value: "end", label: t.player.sleepEndEpisode },
  ];
  const minutes = useShown((state) =>
    state.sleepLeft === null ? null : Math.max(1, Math.ceil(state.sleepLeft / 60)),
  );
  const moon = useRef<SVGSVGElement>(null);
  const on = sleep !== "off";
  return (
    <SelectField
      name="sleep"
      label={t.player.sleepTimer}
      value={String(sleep)}
      options={options}
      onChange={(value) => {
        setSleep(sleepOption(value));
        if (moon.current === null) return;
        // The moon swings down like a head that nods off, or shakes itself awake.
        const side = value === "off" ? 1 : -1;
        const pose = (r: number, s: number) => ({ transform: `rotate(${r}deg) scale(${s})` });
        move(
          moon.current,
          [
            pose(0, 1),
            { ...pose(30 * side, 1.14), offset: 0.32 },
            { ...pose(-11 * side, 0.98), offset: 0.64 },
            pose(0, 1),
          ],
          { duration: 860, delay: 90 },
        );
      }}
      face={
        <>
          <svg
            ref={moon}
            className="moon"
            viewBox="0 0 36 36"
            aria-hidden="true"
            data-on={on ? "" : undefined}
          >
            <path className="paint" d="M20 3C2 4 0 29 18 32Q31 34 34 19C21 26 12 13 20 3Z" />
            <path d="M11 16q2 3 5 0M16 23q2 2 4 0" />
            <path className="zzz" d="M22 9h5l-5 5h5" />
          </svg>
          <span className="label" data-on={on ? "" : undefined}>
            {minutes !== null
              ? t.player.minutesShort(minutes)
              : on
                ? t.player.untilEnd
                : t.player.timer}
          </span>
        </>
      }
    />
  );
}
