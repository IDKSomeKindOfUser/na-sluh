import {
  type ChangeEvent,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ACTIVITIES, TIME_LABELS } from "@/home/recommend";
import type { Activity, HomeState } from "@/home/types";
import { useLang, useTexts } from "@/i18n/client";
import { kick } from "@/motion/moves";
import { KeyCap } from "./cap";

const STOP_COUNT = TIME_LABELS.length - 1;
const STOPS = Array.from({ length: TIME_LABELS.length }, (_, index) => index);
const TOUCH_SLOP = 6;

interface HomeControlsProps {
  state: HomeState;
  phone: boolean;
  onActivity: (activity: Activity) => void;
  onTime: (time: number) => void;
  onPieces: () => void;
}

export function HomeControls({ state, phone, onActivity, onTime, onPieces }: HomeControlsProps) {
  const lang = useLang();
  const t = useTexts();
  const times = t.times;
  const { time } = state;
  const label = times[time] ?? times[1] ?? "";
  const knob = (time / STOP_COUNT) * 100;
  const scaleRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const ticksRef = useRef<HTMLDivElement>(null);
  const amountRef = useRef<HTMLSpanElement>(null);
  const dragRef = useRef<number | null>(null);
  const touchRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    horizontal: boolean;
  } | null>(null);
  const pendingTimeRef = useRef(time);
  const [leavingIndex, setLeavingIndex] = useState<number | null>(null);

  // The key and switch can paint before the picker replaces the record.
  const [pressedKey, setPressedKey] = useState(state.activity);
  const [pressedPieces, setPressedPieces] = useState(state.pieces);
  useLayoutEffect(() => {
    setPressedKey(state.activity);
    setPressedPieces(state.pieces);
  }, [state]);

  useEffect(() => {
    if (dragRef.current !== null || pendingTimeRef.current === time) return;
    pendingTimeRef.current = time;
    setLeavingIndex(null);
  }, [time]);

  const applyTime = (next: number) => {
    if (next === pendingTimeRef.current) return;
    setLeavingIndex(pendingTimeRef.current);
    pendingTimeRef.current = next;
    onTime(next);
  };

  const answerTick = (index: number) => {
    const tick = ticksRef.current?.children[index];
    if (tick instanceof HTMLElement) kick(tick, { sx: 0.4, sy: 0.6 }, 620, 90);
  };

  const scrub = (clientX: number) => {
    const scale = scaleRef.current;
    const knobEl = knobRef.current;
    if (scale === null || knobEl === null) return pendingTimeRef.current;
    const rect = scale.getBoundingClientRect();
    const track = Math.max(1, rect.width - 34);
    const fraction = Math.min(1, Math.max(0, (clientX - rect.left - 17) / track));
    knobEl.style.setProperty("--pos", (fraction * 100).toFixed(3));
    const nearest = Math.round(STOP_COUNT * fraction);
    applyTime(nearest);
    return nearest;
  };

  const startDrag = (event: ReactPointerEvent<HTMLInputElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    const input = event.currentTarget;
    input.focus({ preventScroll: true });
    input.setPointerCapture(event.pointerId);
    dragRef.current = event.pointerId;
    pendingTimeRef.current = time;
    scaleRef.current?.classList.add("is-dragging");
    if (event.pointerType === "touch") {
      touchRef.current = {
        startX: event.clientX,
        startY: event.clientY,
        startTime: time,
        horizontal: false,
      };
      return;
    }
    touchRef.current = null;
    scrub(event.clientX);
  };

  const moveDrag = (event: ReactPointerEvent<HTMLInputElement>) => {
    if (dragRef.current !== event.pointerId) return;
    const touch = touchRef.current;
    if (touch === null) {
      scrub(event.clientX);
      return;
    }
    if (!touch.horizontal) {
      const dx = event.clientX - touch.startX;
      const dy = event.clientY - touch.startY;
      if (Math.abs(dx) <= TOUCH_SLOP || Math.abs(dx) <= Math.abs(dy)) return;
      touch.horizontal = true;
    }
    scrub(event.clientX);
  };

  const endDrag = (event: ReactPointerEvent<HTMLInputElement>, applyPointer: boolean) => {
    if (dragRef.current !== event.pointerId) return;
    const touch = touchRef.current;
    touchRef.current = null;
    let nearest: number;
    if (touch !== null) {
      let commit = applyPointer;
      if (commit && !touch.horizontal) {
        const dx = event.clientX - touch.startX;
        const dy = event.clientY - touch.startY;
        if (Math.abs(dx) > TOUCH_SLOP && Math.abs(dx) > Math.abs(dy)) {
          touch.horizontal = true;
        } else if (Math.hypot(dx, dy) > TOUCH_SLOP) {
          commit = false;
        }
      }
      if (!commit) {
        if (touch.horizontal) applyTime(touch.startTime);
        dragRef.current = null;
        scaleRef.current?.classList.remove("is-dragging");
        knobRef.current?.style.removeProperty("--pos");
        return;
      }
      nearest = scrub(event.clientX);
    } else {
      nearest = applyPointer ? scrub(event.clientX) : pendingTimeRef.current;
    }
    dragRef.current = null;
    scaleRef.current?.classList.remove("is-dragging");
    knobRef.current?.style.removeProperty("--pos");
    answerTick(nearest);
  };

  const changeTime = (event: ChangeEvent<HTMLInputElement>) => {
    // Under a finger the browser moves the slider at once; the drag above decides instead.
    if (dragRef.current !== null) return;
    const next = Number(event.target.value);
    applyTime(next);
    answerTick(next);
  };

  // On a phone the switch stands to the right of the slider, on a computer above it.
  // Its place in the page follows, so Tab goes in the order on the screen.
  const toggle = (
    <button
      className="toggle"
      type="button"
      aria-pressed={pressedPieces}
      onClick={() => {
        onPieces();
        setPressedPieces((pressed) => !pressed);
      }}
    >
      <span className="switch" aria-hidden="true">
        <span className="traveller">
          <span className="ball" />
        </span>
      </span>
      <span className="label">{t.sittings.parts}</span>
    </button>
  );

  return (
    <section className="controls wrap" aria-label={t.home.controlsAria}>
      <div>
        <h2>{t.home.question}</h2>
        {lang === "en" ? (
          <p
            className="recordings"
            style={{
              color: "var(--ink)",
              opacity: 1,
              fontSize: "0.875rem",
              fontWeight: 500,
              lineHeight: 1.35,
              marginBottom: 10,
            }}
          >
            {t.home.recordingsInRussian}
          </p>
        ) : null}
        <div className="keys">
          {ACTIVITIES.map((item) => {
            const words = t.activities[item.id];
            return (
              <button
                key={item.id}
                type="button"
                className="key"
                aria-pressed={pressedKey === item.id}
                onClick={() => {
                  onActivity(item.id);
                  setPressedKey(item.id);
                }}
              >
                <KeyCap activity={item.id} name={words.name} short={words.short} />
              </button>
            );
          })}
        </div>
      </div>
      <div className="time">
        <div className="row time-head">
          <label className="duration" htmlFor="duration">
            <span className="full">{t.home.timePrefix}</span>
            <span id="amount" ref={amountRef}>
              {times.map((text, index) => {
                const base = index === time ? "now" : index < time ? "past" : "";
                const className =
                  index === leavingIndex ? `${base} leaving`.trim() : base || undefined;
                return (
                  <span
                    key={text}
                    className={className}
                    data-text={text}
                    aria-hidden={index === time ? undefined : true}
                  >
                    {index === time ? text : null}
                  </span>
                );
              })}
            </span>
          </label>
          {phone ? null : toggle}
        </div>
        <div className="tuner">
          <div className="scale" ref={scaleRef}>
            <div className="ticks" aria-hidden="true" ref={ticksRef}>
              {STOPS.map((index) => (
                <i key={index} />
              ))}
            </div>
            <input
              id="duration"
              type="range"
              min="0"
              max={STOP_COUNT}
              step="1"
              value={time}
              aria-label={t.filter.time}
              aria-valuetext={label}
              onChange={changeTime}
              onPointerDown={startDrag}
              onPointerMove={moveDrag}
              onPointerUp={(event) => endDrag(event, true)}
              onPointerCancel={(event) => endDrag(event, false)}
              onLostPointerCapture={(event) => endDrag(event, false)}
            />
            <div
              className="knob"
              ref={knobRef}
              aria-hidden="true"
              style={{ "--stop": knob } as CSSProperties}
            >
              <span className="handle">
                <span className="pin" />
              </span>
            </div>
          </div>
          <div className="row ends">
            <span>{times[0]}</span>
            <span>{times[STOP_COUNT]}</span>
          </div>
        </div>
        {phone ? toggle : null}
      </div>
    </section>
  );
}
