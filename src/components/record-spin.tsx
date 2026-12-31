"use client";

import { useEffect } from "react";
import { reducedMotion } from "@/motion/engine";
import { animate, clamp, follow, halt, type Step } from "@/motion/spring";

const TOP_SPEED = 1200; // degrees per second at the fastest flick
const SLOWDOWN = 0.52; // seconds: the disc coasts for a while and settles
const REST_SPEED = 0.25; // degrees per second: below this the disc is at rest
const STILL_DECAY = 80; // ms: a pause before letting go takes the speed away

const bearing = (x: number, y: number, cx: number, cy: number) =>
  (Math.atan2(y - cy, x - cx) * 180) / Math.PI;

/**
 * Turns the disc sticking out of the sleeve on the item page. Decoration only: no focus stop,
 * no role. The disc keeps its own angle, so grabbing it while it coasts stops it in place.
 */
export function RecordSpin() {
  useEffect(() => {
    const disc = document.querySelector<HTMLElement>(".detail .feature > .art .record .disc");
    if (disc === null) return;

    let angle = 0;
    let speed = 0;
    let pointer: number | null = null;
    let cx = 0;
    let cy = 0;
    let last = 0;
    let stamp = 0;

    const paint = () => {
      disc.style.transform = `rotate(${angle.toFixed(3)}deg)`;
    };

    const coast: Step = (dt) => {
      speed = follow(speed, 0, dt, SLOWDOWN);
      if (Math.abs(speed) < REST_SPEED) {
        speed = 0;
        return false;
      }
      angle += dt * speed;
      paint();
      return true;
    };

    const grab = (event: PointerEvent) => {
      if (pointer !== null || !event.isPrimary) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      pointer = event.pointerId;
      halt(coast);
      speed = 0;
      const rect = disc.getBoundingClientRect();
      cx = rect.left + rect.width / 2;
      cy = rect.top + rect.height / 2;
      last = bearing(event.clientX, event.clientY, cx, cy);
      stamp = performance.now();
      try {
        disc.setPointerCapture(pointer);
      } catch {
        // The pointer may already be gone; the window listeners still see the rest.
      }
    };

    const turn = (event: PointerEvent) => {
      if (pointer !== event.pointerId) return;
      const now = performance.now();
      const next = bearing(event.clientX, event.clientY, cx, cy);
      const delta = ((((next - last + 540) % 360) + 360) % 360) - 180;
      if (Math.abs(delta) > 0.05) {
        speed = clamp((delta * 1000) / Math.max(8, now - stamp), -TOP_SPEED, TOP_SPEED);
      }
      angle += delta;
      stamp = now;
      last = next;
      paint();
    };

    const release = (event: PointerEvent) => {
      if (pointer !== event.pointerId) return;
      pointer = null;
      speed *= Math.exp(-Math.max(0, performance.now() - stamp) / STILL_DECAY);
      if (reducedMotion() || Math.abs(speed) < REST_SPEED) {
        speed = 0;
        return;
      }
      animate(coast);
    };

    disc.addEventListener("pointerdown", grab);
    window.addEventListener("pointermove", turn, { passive: true });
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    disc.addEventListener("lostpointercapture", release);

    return () => {
      halt(coast);
      disc.removeEventListener("pointerdown", grab);
      window.removeEventListener("pointermove", turn);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
      disc.removeEventListener("lostpointercapture", release);
    };
  }, []);

  return null;
}
