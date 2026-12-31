import { afterEach, beforeEach, expect, test, vi } from "vitest";

let still = false;
let now = 0;
let frames: ((now: number) => void)[] = [];

beforeEach(() => {
  vi.resetModules();
  still = false;
  now = 1000;
  frames = [];
  vi.stubGlobal("window", {
    matchMedia: () => ({
      get matches() {
        return still;
      },
    }),
  });
  vi.stubGlobal("requestAnimationFrame", (run: (now: number) => void) => frames.push(run));
});

afterEach(() => vi.unstubAllGlobals());

function play(seconds: number, fps = 144) {
  for (let i = 0; i < seconds * fps; i++) {
    now += 1000 / fps;
    for (const run of frames.splice(0)) run(now);
  }
}

test("пружина приходит ровно в цель и засыпает", async () => {
  const { spring } = await import("@/motion/spring");
  const seen: number[] = [];
  const s = spring((v) => seen.push(v));
  s.to(1);
  play(2);
  expect(s.value).toBe(1);
  expect(Math.max(...seen)).toBeGreaterThan(1);
  expect(Math.max(...seen)).toBeLessThan(1.05);
  expect(frames).toHaveLength(0);
});

test("разворот на полпути продолжает движение без скачка", async () => {
  const { spring } = await import("@/motion/spring");
  const seen: number[] = [];
  const s = spring((v) => seen.push(v));
  s.to(1);
  play(0.12);
  const turn = seen.length;
  s.to(0);
  play(2);
  const steps = seen.slice(1).map((v, i) => Math.abs(v - (seen[i] ?? 0)));
  const before = steps[turn - 2] ?? 0;
  expect(before).toBeGreaterThan(0);
  expect(Math.abs((steps[turn - 1] ?? 0) - before)).toBeLessThan(before * 0.4);
  expect(s.value).toBe(0);
});

test("путь пружины одинаков на 60 и 144 кадрах", async () => {
  const { spring } = await import("@/motion/spring");
  const slow = spring(() => {});
  slow.to(1);
  play(0.25, 60);
  const a = slow.value;
  slow.set(0);
  play(0.05);
  slow.to(1);
  play(0.25, 144);
  expect(Math.abs(slow.value - a)).toBeLessThan(0.08);
});

test("без движения пружина и очередь сразу в конце", async () => {
  still = true;
  const { spring, cue } = await import("@/motion/spring");
  const seen: number[] = [];
  const s = spring((v) => seen.push(v));
  s.to(1, 0.5, 40);
  expect(seen).toEqual([1]);
  const order: string[] = [];
  cue().play([
    [0, () => order.push("a")],
    [5, () => order.push("b")],
  ]);
  expect(order).toEqual(["a", "b"]);
  expect(frames).toHaveLength(0);
});

test("очередь идёт по порядку, новая заменяет старую, stop отменяет остаток", async () => {
  const { cue } = await import("@/motion/spring");
  const order: string[] = [];
  const c = cue();
  c.play([
    [0, () => order.push("a")],
    [0.5, () => order.push("b")],
  ]);
  play(0.2);
  expect(order).toEqual(["a"]);
  c.play([
    [0.1, () => order.push("c")],
    [0.4, () => order.push("d")],
  ]);
  play(0.2);
  c.stop();
  play(1);
  expect(order).toEqual(["a", "c"]);
});
