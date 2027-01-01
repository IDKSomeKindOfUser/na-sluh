"use client";

import {
  type FocusEventHandler,
  type KeyboardEventHandler,
  type RefObject,
  useLayoutEffect,
  useRef,
} from "react";
import { needleAngle, Spring } from "@/player/needle";

interface VolumeMeterProps {
  value: number;
  open: boolean;
  label: string;
  percent: (value: number) => string;
  onVolume: (level: number) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  onKeyDown: KeyboardEventHandler<HTMLInputElement>;
  onBlur: FocusEventHandler<HTMLInputElement>;
}

interface PaintState {
  p: number;
  press: number;
}

interface Runtime {
  open(): void;
  close(): void;
  sync(): void;
}

/** How long .vol-panel takes to leave, see deck.css. */
export const EXIT_MS = 200;
const CX = 120;
const CY = 178;
const R = 122;
const LIMIT: readonly [number, number] = [-0.03, 1.03];
const A = needleAngle(1);
const LEN = 2 * A * R;
const TICKS = Array.from({ length: 21 }, (_, index) => index);

const clamp = (value: number, from: number, to: number) => Math.min(to, Math.max(from, value));

const at = (angle: number, radius: number) =>
  `${(CX + Math.sin(angle) * radius).toFixed(2)} ${(CY - Math.cos(angle) * radius).toFixed(2)}`;

const ARC = `M${at(needleAngle(0), R)}A${R} ${R} 0 0 1 ${at(A, R)}`;

function fillOffset(p: number): string {
  const angle = needleAngle(p);
  return (LEN * (1 - clamp((angle + A) / (2 * A), 0, 1))).toFixed(2);
}

function handTransform(p: number): string {
  const angle = needleAngle(p);
  return `translate(${CX} ${CY}) rotate(${((angle * 180) / Math.PI).toFixed(3)})`;
}

function tipTransform(press: number): string {
  return `translate(0 ${-R}) scale(${(1 + press * 0.13).toFixed(3)})`;
}

function tickTransform(p: number, index: number): string {
  const place = needleAngle(index / 20);
  const near = Math.exp(-(((index / 20 - p) / 0.085) ** 2));
  return `translate(${at(place, 137.5 + near * 2.5)}) rotate(${((place * 180) / Math.PI).toFixed(2)}) scale(1 ${(1 + near * 0.75).toFixed(3)})`;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** The needle level meter: the drawing is changed through refs, never through React state. */
export function VolumeMeter({
  value,
  open,
  label,
  percent,
  onVolume,
  inputRef,
  onKeyDown,
  onBlur,
}: VolumeMeterProps) {
  const fillRef = useRef<SVGPathElement>(null);
  const handRef = useRef<SVGGElement>(null);
  const tipRef = useRef<SVGGElement>(null);
  const numRef = useRef<SVGTextElement>(null);
  const tickRefs = useRef<(SVGPathElement | null)[]>([]);
  const paintState = useRef<PaintState | null>(null);
  const runtime = useRef<Runtime | null>(null);
  const latest = useRef({ percent, onVolume });
  latest.current = { percent, onVolume };

  useLayoutEffect(() => {
    const input = inputRef.current;
    const fill = fillRef.current;
    const hand = handRef.current;
    const tip = tipRef.current;
    const num = numRef.current;
    if (input === null || fill === null || hand === null || tip === null || num === null) {
      return;
    }

    // pos is the drawn place. In a drag it is the pointer itself plus a gap that springs to zero.
    const pos = new Spring(0, 230);
    const gap = new Spring(0, 520, 1);
    const press = new Spring(0, 520);
    let active = false;
    let drag = false;
    let point = 0;
    let speed = 0;
    let stamp = 0;
    let frame = 0;
    let last = 0;

    const paint = () => {
      const p = clamp(pos.x, LIMIT[0], LIMIT[1]);
      const tipScale = press.x;
      paintState.current = { p, press: tipScale };
      fill.setAttribute("stroke-dashoffset", fillOffset(p));
      hand.setAttribute("transform", handTransform(p));
      tip.setAttribute("transform", tipTransform(tipScale));
      tickRefs.current.forEach((mark, index) => {
        mark?.setAttribute("transform", tickTransform(p, index));
      });
    };

    const readout = () => {
      const v = Number(input.value);
      const text = latest.current.percent(v);
      num.textContent = text;
      input.setAttribute("aria-valuetext", text);
    };

    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.032);
      last = now;
      press.step(dt);
      if (drag) {
        gap.step(dt);
        pos.x = point + gap.x;
      } else {
        pos.step(dt);
      }
      paint();
      const done = press.still && (drag ? gap.still : pos.still);
      frame = done ? 0 : requestAnimationFrame(tick);
    };

    const wake = () => {
      if (!active) return;
      if (prefersReducedMotion()) {
        if (frame !== 0) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
        if (drag) {
          gap.set(0);
          pos.set(point);
        } else {
          press.set(0);
          gap.set(0);
          pos.set(Number(input.value) / 100);
        }
        paint();
        return;
      }
      if (frame === 0) {
        if (!drag && press.still && pos.still) return;
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    };

    const sync = () => {
      readout();
      if (!drag) pos.to = Number(input.value) / 100;
      wake();
    };

    const where = (event: PointerEvent) => {
      const box = input.getBoundingClientRect();
      return clamp((event.clientX - box.left - 14) / (box.width - 28), 0, 1);
    };

    const pointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      input.setPointerCapture(event.pointerId);
      drag = true;
      point = where(event);
      speed = 0;
      stamp = event.timeStamp;
      if (prefersReducedMotion()) {
        gap.set(0);
        press.set(1);
      } else {
        gap.x = pos.x - point;
        gap.v = pos.v;
        gap.to = 0;
        press.to = 1;
      }
      wake();
    };

    const pointerMove = (event: PointerEvent) => {
      if (!drag) return;
      const next = where(event);
      const dt = Math.max((event.timeStamp - stamp) / 1000, 0.001);
      speed = speed * 0.5 + ((next - point) / dt) * 0.5;
      point = next;
      stamp = event.timeStamp;
      wake();
    };

    const drop = (event: PointerEvent) => {
      if (!drag) return;
      drag = false;
      if (prefersReducedMotion()) {
        press.set(0);
        gap.set(0);
      } else {
        press.to = 0;
        pos.v = gap.v + (event.timeStamp - stamp < 60 ? clamp(speed, -4, 4) : 0);
      }
      sync();
    };

    const onInput = () => {
      sync();
      latest.current.onVolume(Number(input.value) / 100);
    };

    input.addEventListener("input", onInput);
    input.addEventListener("change", onInput);
    input.addEventListener("pointerdown", pointerDown);
    input.addEventListener("pointermove", pointerMove);
    input.addEventListener("pointerup", drop);
    input.addEventListener("pointercancel", drop);
    input.addEventListener("lostpointercapture", drop);

    runtime.current = {
      open() {
        if (frame !== 0) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
        active = true;
        drag = false;
        gap.set(0);
        press.set(0);
        sync();
        paint();
      },
      close() {
        active = false;
        drag = false;
        if (frame !== 0) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
      },
      sync,
    };

    return () => {
      active = false;
      if (frame !== 0) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      input.removeEventListener("input", onInput);
      input.removeEventListener("change", onInput);
      input.removeEventListener("pointerdown", pointerDown);
      input.removeEventListener("pointermove", pointerMove);
      input.removeEventListener("pointerup", drop);
      input.removeEventListener("pointercancel", drop);
      input.removeEventListener("lostpointercapture", drop);
      runtime.current = null;
    };
  }, [inputRef]);

  useLayoutEffect(() => {
    const rt = runtime.current;
    if (rt === null) return;
    if (open) rt.open();
    else rt.close();
  }, [open]);

  useLayoutEffect(() => {
    const rt = runtime.current;
    const input = inputRef.current;
    if (rt === null || input === null) return;
    const next = String(value);
    if (input.value !== next) input.value = next;
    rt.sync();
  }, [value, inputRef]);

  const painted = paintState.current;
  const p = painted === null ? clamp(value / 100, LIMIT[0], LIMIT[1]) : painted.p;
  const press = painted === null ? 0 : painted.press;
  const text = percent(value);

  return (
    <>
      <svg className="vol-meter" viewBox="0 0 240 164" aria-hidden="true">
        <g strokeLinecap="round">
          <path className="meter-edge" d={ARC} strokeWidth={20} />
          <path className="meter-track" d={ARC} strokeWidth={15} />
          <path
            ref={fillRef}
            className="fill"
            d={ARC}
            strokeWidth={15}
            strokeDasharray={`${LEN} 999`}
            strokeDashoffset={fillOffset(p)}
          />
          <g className="ticks">
            {TICKS.map((i) => (
              <path
                key={i}
                ref={(node) => {
                  tickRefs.current[i] = node;
                }}
                d="M0 0V-7"
                strokeWidth={i % 5 ? 2 : 4}
                transform={tickTransform(p, i)}
              />
            ))}
          </g>
        </g>
        <g
          className="meter-speakers"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M17 137h5l6-5v16l-6-5h-5Z" />
          <path d="M201 137h5l6-5v16l-6-5h-5ZM217 136q3 4 0 8M221 132q6 8 0 16" />
        </g>
        <g ref={handRef} className="hand" transform={handTransform(p)}>
          <path className="meter-shaft" d={`M0-50V-${R}`} strokeWidth={5} />
          <g ref={tipRef} className="tip" transform={tipTransform(press)}>
            <circle className="meter-tip-face" r={14.5} strokeWidth={3.5} />
            <path className="live" d="M-3.5-5V5M3.5-5V5" strokeWidth={2.6} strokeLinecap="round" />
            <path
              className="cross"
              transform="rotate(47.5)"
              d="M-4.5-4.5L4.5 4.5M4.5-4.5L-4.5 4.5"
              strokeWidth={3}
              strokeLinecap="round"
            />
          </g>
        </g>
        <circle className="meter-dome" cx={CX} cy={CY} r={62} />
        <text ref={numRef} className="num" x={CX} y={151} textAnchor="middle" fontSize={26}>
          {text}
        </text>
      </svg>
      <input
        ref={inputRef}
        type="range"
        min={0}
        max={100}
        step={5}
        defaultValue={value}
        aria-label={label}
        aria-valuetext={text}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      />
    </>
  );
}
