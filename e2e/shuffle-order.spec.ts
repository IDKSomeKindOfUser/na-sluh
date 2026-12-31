import { expect, test } from "@playwright/test";

/* The falling sleeve has to cover the ones behind it. Firefox sorted a 3D context wrongly, so
   the order is set by hand and checked here at one instant of the flick. */
test("the falling sleeve paints over the sleeves behind it", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.clock.runFor(2000);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await page.getByRole("button", { name: "Другое", exact: true }).click();
  await page.clock.runFor(192);

  const sleeves = await page.locator(".shuffle-stack .sleeve").evaluateAll((all) =>
    all.map((el) => {
      const style = (el as HTMLElement).style;
      return {
        order: Number(style.zIndex),
        tilt: Number(/rotateX\((-?[\d.]+)deg\)/.exec(style.transform)?.[1]),
        visible: Number(style.opacity) > 0,
      };
    }),
  );
  const shown = sleeves.filter((sleeve) => sleeve.visible).sort((a, b) => a.tilt - b.tilt);
  const front = shown[0];
  expect(front?.tilt).toBeLessThan(-5);
  expect(shown.slice(1).every((sleeve) => sleeve.order < (front?.order ?? 0))).toBe(true);
  expect(new Set(shown.map((sleeve) => sleeve.order)).size).toBe(shown.length);
});
