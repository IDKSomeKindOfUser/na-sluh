import { expect, type Page, test } from "@playwright/test";

// Both books have the «Слушать здесь» button: one plays a YouTube video, one LibriVox audio.
const BOOKS = ["/item/piknik-na-obochine", "/item/ohota-na-elektroovets"];

async function edges(page: Page, selector: string) {
  const found = await page.locator(selector).boundingBox();
  if (found === null) throw new Error(`No box for ${selector}`);
  return {
    left: Math.round(found.x),
    top: Math.round(found.y),
    right: Math.round(found.x + found.width),
    bottom: Math.round(found.y + found.height),
  };
}

for (const book of BOOKS) {
  test(`the hover colour of the book button stays inside its frame: ${book}`, async ({ page }) => {
    await page.goto(book);
    const button = page.locator(".book-go");
    await expect(async () => {
      await page.mouse.move(0, 0);
      await button.hover();
      await expect(button.locator(".ink")).toBeAttached({ timeout: 500 });
    }).toPass();

    // The ink lies inside the face, so it is never wider or taller than the face itself.
    const face = await edges(page, ".book-go > .cap");
    const ink = await edges(page, ".book-go .ink");
    expect(ink.left).toBeGreaterThanOrEqual(face.left);
    expect(ink.top).toBeGreaterThanOrEqual(face.top);
    expect(ink.right).toBeLessThanOrEqual(face.right);
    expect(ink.bottom).toBeLessThanOrEqual(face.bottom);
  });
}
