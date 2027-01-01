import { describe, expect, it } from "vitest";
import { needleAngle, Spring } from "@/player/needle";

const run = (spring: Spring, seconds: number) => {
  for (let time = 0; time < seconds; time += 1 / 60) spring.step(1 / 60);
};

describe("needle angle", () => {
  it("stands upright in the middle and leans the same way to both ends", () => {
    expect(needleAngle(0.5)).toBeCloseTo(0, 6);
    expect(needleAngle(1)).toBeCloseTo(Math.asin(90 / 122), 6);
    expect(needleAngle(0)).toBeCloseTo(-needleAngle(1), 6);
  });
});

describe("spring", () => {
  it("overshoots a little and comes to rest on the target", () => {
    const spring = new Spring(0, 230);
    spring.to = 1;
    let highest = 0;
    for (let frame = 0; frame < 120; frame += 1) {
      spring.step(1 / 60);
      highest = Math.max(highest, spring.x);
    }
    expect(highest).toBeGreaterThan(1.005);
    expect(highest).toBeLessThan(1.05);
    expect(spring.x).toBe(1);
    expect(spring.still).toBe(true);
  });

  it("keeps its speed when the target changes on the way", () => {
    const spring = new Spring(0, 230);
    spring.to = 1;
    run(spring, 0.05);
    const speed = spring.v;
    expect(speed).toBeGreaterThan(0);
    spring.to = 0;
    expect(spring.v).toBe(speed);
    expect(spring.still).toBe(false);
  });

  it("can be placed at once", () => {
    const spring = new Spring(0, 230);
    spring.to = 1;
    run(spring, 0.05);
    spring.set(0.4);
    expect([spring.x, spring.to, spring.v, spring.still]).toEqual([0.4, 0.4, 0, true]);
  });
});
