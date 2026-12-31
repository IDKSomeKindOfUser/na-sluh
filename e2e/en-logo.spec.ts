import { expect, test } from "@playwright/test";

const versions = [
  { path: "/", name: "На слух", side: "Б" },
  { path: "/en", name: "Na Sluh", side: "B" },
  { path: "/en/catalog", name: "Na Sluh", side: "B" },
] as const;

test("the drawn logo is Cyrillic on Russian pages and Latin on English ones", async ({ page }) => {
  for (const { path, name, side } of versions) {
    await page.goto(path);
    const brand = page.locator("header a.brand");
    await expect(brand, path).toHaveAttribute("aria-label", name);
    await expect(brand.locator(":scope > .label"), path).toHaveText(name, {
      useInnerText: false,
    });
    await expect(brand.locator(":scope > .cassette .cassette-label"), path).toHaveText(
      `${side}${name}`,
    );
    const marked = await brand.evaluate((node) => node.querySelectorAll('[lang="ru"]').length);
    expect(marked > 0, `${path}: Russian marking only on the Russian logo`).toBe(
      name === "На слух",
    );
  }
});
