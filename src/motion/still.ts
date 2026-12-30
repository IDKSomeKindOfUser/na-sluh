/**
 * When something near the end of the page folds, the page gets shorter and the browser moves the
 * whole screen. Call this before the change: the page keeps its length, and the spare part at
 * the bottom goes away unseen, as soon as it is below the screen.
 * With `again` false a page that is already held keeps the length measured before the change.
 */
export function keepScreenStill(again = true): void {
  const page = document.querySelector<HTMLElement>(".page");
  if (page === null) return;
  const held = page.dataset.still !== undefined;
  if (held && !again) return;
  page.style.minHeight = `${page.getBoundingClientRect().height}px`;
  if (held) return;
  page.dataset.still = "";

  const trim = () => {
    const box = page.getBoundingClientRect();
    const seen = Math.ceil(window.innerHeight - box.top);
    if (page.isConnected && seen < Number.parseFloat(page.style.minHeight)) {
      page.style.minHeight = `${seen}px`;
    }
    // The content itself is longer than the seen part again, so there is nothing spare left.
    if (page.isConnected && page.getBoundingClientRect().height <= seen + 1) return;
    page.style.minHeight = "";
    delete page.dataset.still;
    window.removeEventListener("scroll", trim);
    window.removeEventListener("resize", trim);
  };
  window.addEventListener("scroll", trim, { passive: true });
  window.addEventListener("resize", trim, { passive: true });
}
