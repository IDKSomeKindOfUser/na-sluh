import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
} from "react";
import { ACTIVITIES, TIME_LABELS } from "@/home/recommend";
import type { Activity } from "@/home/types";
import { ActivityDrawing } from "./icons";

const RELEASE_MS = 420;

function reducedMotion(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

interface HomeControlsProps {
  activity: Activity;
  time: number;
  pieces: boolean;
  phone: boolean;
  onActivity: (activity: Activity) => void;
  onTime: (time: number) => void;
  onPieces: () => void;
}

export function HomeControls({
  activity,
  time,
  pieces,
  phone,
  onActivity,
  onTime,
  onPieces,
}: HomeControlsProps) {
  const positions = Array.from({ length: TIME_LABELS.length }, (_, index) => index);
  const label = TIME_LABELS[time] ?? TIME_LABELS[1];
  const knob = (time / (TIME_LABELS.length - 1)) * 100;
  const scaleRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLDivElement>(null);
  const amountRef = useRef<HTMLSpanElement>(null);
  const detachRef = useRef<(() => void) | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const labelAnimRef = useRef<Animation | null>(null);
  const labelShownRef = useRef(label);

  useEffect(() => {
    if (labelShownRef.current === label) return;
    labelShownRef.current = label;
    const node = amountRef.current;
    labelAnimRef.current?.cancel();
    labelAnimRef.current = null;
    if (node === null || reducedMotion()) return;
    labelAnimRef.current = node.animate(
      [
        { transform: "translateY(40%)", opacity: 0 },
        { transform: "translateY(0)", opacity: 1 },
      ],
      { duration: 220, easing: "cubic-bezier(0.22, 0.62, 0.28, 1)" },
    );
  }, [label]);

  useEffect(
    () => () => {
      detachRef.current?.();
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
      labelAnimRef.current?.cancel();
    },
    [],
  );

  const clearReleasing = () => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    scaleRef.current?.classList.remove("is-releasing");
  };

  // While the thumb is dragged the knob follows the pointer without a transition.
  // A click on the track or a key moves it with the spring transition.
  const startDrag = (event: ReactPointerEvent<HTMLInputElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    detachRef.current?.();
    const startX = event.clientX;
    const startY = event.clientY;
    const pointerId = event.pointerId;
    const scale = scaleRef.current;
    const knobEl = knobRef.current;
    if (scale === null || knobEl === null) return;
    knobEl.style.removeProperty("--pos");
    scale.classList.remove("is-dragging");
    clearReleasing();
    const track = knobEl.getBoundingClientRect();
    let dragging = false;
    let pending: number | null = null;
    let frame = 0;

    const positionAt = (clientX: number) => {
      if (track.width <= 0) return 0;
      const ratio = (clientX - track.left) / track.width;
      return Math.min(100, Math.max(0, ratio * 100));
    };

    const apply = () => {
      frame = 0;
      if (pending === null) return;
      knobEl.style.setProperty("--pos", pending.toFixed(3));
    };

    const detach = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("blur", onBlur);
      if (frame !== 0) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      detachRef.current = null;
    };

    const finish = () => {
      detach();
      if (!dragging) return;
      if (pending !== null) {
        knobEl.style.setProperty("--pos", pending.toFixed(3));
        pending = null;
        void knobEl.offsetWidth;
      }
      scale.classList.remove("is-dragging");
      scale.classList.add("is-releasing");
      knobEl.style.removeProperty("--pos");
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        scale.classList.remove("is-releasing");
      }, RELEASE_MS + 30);
    };

    const move = (moved: PointerEvent) => {
      if (moved.pointerId !== pointerId) return;
      if (!dragging) {
        if (Math.hypot(moved.clientX - startX, moved.clientY - startY) <= 3) return;
        dragging = true;
        scale.classList.add("is-dragging");
      }
      pending = positionAt(moved.clientX);
      if (frame === 0) frame = requestAnimationFrame(apply);
    };

    const onUp = (ended: PointerEvent) => {
      if (ended.pointerId === pointerId) finish();
    };

    const onCancel = (cancelled: PointerEvent) => {
      if (cancelled.pointerId === pointerId) finish();
    };

    const onBlur = () => finish();

    detachRef.current = detach;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("blur", onBlur);
  };

  // On a phone the switch stands to the right of the slider, on a computer above it.
  // Its place in the page follows, so Tab goes in the order on the screen.
  const toggle = (
    <button className="toggle" type="button" aria-pressed={pieces} onClick={onPieces}>
      Кусками
    </button>
  );

  return (
    <section className="controls wrap" aria-label="Подбор">
      <div>
        <h2>Что делаете?</h2>
        <div className="keys">
          {ACTIVITIES.map((item) => (
            <button
              key={item.id}
              type="button"
              className="key"
              aria-pressed={activity === item.id}
              onClick={() => onActivity(item.id)}
            >
              <ActivityDrawing activity={item.id} />
              <span className="full">{item.name}</span>
              <span className="small">{item.short}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="time">
        <div className="row time-head">
          <label className="duration" htmlFor="duration">
            <span className="full">Время · </span>
            <span id="amount" ref={amountRef}>
              {label}
            </span>
          </label>
          {phone ? null : toggle}
        </div>
        <div className="tuner">
          <div className="scale" ref={scaleRef}>
            <div className="ticks" aria-hidden="true">
              {positions.map((index) => (
                <i key={index} className={index === time ? "is-current" : undefined} />
              ))}
            </div>
            <input
              id="duration"
              type="range"
              min="0"
              max={TIME_LABELS.length - 1}
              step="1"
              value={time}
              aria-label="Сколько времени"
              aria-valuetext={label}
              onChange={(event) => onTime(Number(event.target.value))}
              onPointerDown={startDrag}
              onKeyDown={() => clearReleasing()}
            />
            <div className="knob" ref={knobRef} style={{ "--stop": knob } as CSSProperties} />
          </div>
          <div className="row ends">
            <span>20 минут</span>
            <span>2 часа</span>
          </div>
        </div>
        {phone ? toggle : null}
      </div>
    </section>
  );
}
