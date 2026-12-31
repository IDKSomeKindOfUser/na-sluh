/**
 * What one kind of control does besides the common circle and press. Every field is optional.
 * `press` runs after React has painted the new state. Selectors looked up inside `el` also find
 * the copy inside the circle, so both readings move together.
 */
export interface Gesture {
  selector: string;
  hold?(el: HTMLElement, held: boolean): void;
  press?(el: HTMLElement): void;
  /** The element whose centre the circle grows from, instead of the pointer. */
  origin?(el: HTMLElement): Element | null;
}

// A file button is a label around its input, so the label is the control. So is a key with a list.
const CONTROLS = "a[href], button, [role='option'], label.action, label.pick";
const still = matchMediaSafe("(prefers-reduced-motion: reduce)");

function matchMediaSafe(
  query: string,
): Pick<MediaQueryList, "matches"> & Partial<Pick<MediaQueryList, "addEventListener">> {
  return typeof window === "undefined" ? { matches: true } : window.matchMedia(query);
}

export function reducedMotion(): boolean {
  return still.matches;
}

function controlOf(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const control = target.closest(CONTROLS);
  if (!(control instanceof HTMLElement) || control.matches(":disabled, .skip")) return null;
  return control;
}

/* The copy inside the circle. Its text is drawn by ::before, so textContent, innerText and the
   accessible name of the control stay exactly as they are. */

const DROPPED = new Set(["id", "href", "role", "tabindex", "loading"]);

function wanted(name: string): boolean {
  return !DROPPED.has(name) && !name.startsWith("aria-") && !name.startsWith("data-test");
}

/** React names a flying cover in its style; a second element with that name stops the transition. */
function valueFor(name: string, value: string): string {
  return name === "style" ? value.replace(/view-transition-(name|class):[^;]*;?/g, "") : value;
}

function copyNode(node: Node): Node | null {
  if (node instanceof Text) {
    const span = document.createElement("span");
    span.dataset.ink = node.data;
    return span;
  }
  if (!(node instanceof Element)) return null;
  const copy = node.cloneNode(false) as Element;
  for (const { name, value } of [...copy.attributes]) {
    if (!wanted(name)) copy.removeAttribute(name);
    else if (name === "style") copy.setAttribute(name, valueFor(name, value));
  }
  for (const child of node.childNodes) {
    const inner = copyNode(child);
    if (inner !== null) copy.append(inner);
  }
  return copy;
}

/** Brings the copy up to date without replacing parts that are in motion. */
function sync(from: Element, to: Element, skip: Element): void {
  const sources = [...from.childNodes].filter(
    (node) => node !== skip && (node instanceof Text || node instanceof Element),
  );
  const copies = [...to.childNodes].filter(
    (node) => !(node instanceof Element && node.matches(".ink-blot")),
  );
  sources.forEach((source, i) => {
    const copy = copies[i];
    if (source instanceof Text && copy instanceof HTMLElement && copy.dataset.ink !== undefined) {
      if (copy.dataset.ink !== source.data) copy.dataset.ink = source.data;
    } else if (
      source instanceof Element &&
      copy instanceof Element &&
      copy.tagName === source.tagName &&
      !(copy instanceof HTMLElement && copy.dataset.ink !== undefined)
    ) {
      for (const { name, value } of source.attributes) {
        const next = valueFor(name, value);
        if (wanted(name) && copy.getAttribute(name) !== next) copy.setAttribute(name, next);
      }
      sync(source, copy, skip);
    } else {
      const fresh = copyNode(source);
      if (fresh === null) return;
      if (copy === undefined) to.append(fresh);
      else copy.replaceWith(fresh);
    }
  });
  for (const extra of copies.slice(sources.length)) extra.remove();
}

interface Layer {
  face: HTMLElement;
  ink: HTMLElement;
  blot: HTMLElement;
  watch: MutationObserver;
}

const layers = new Map<HTMLElement, Layer>();

function length(style: CSSStyleDeclaration, name: string, em: number): number {
  const value = Number.parseFloat(style.getPropertyValue(name));
  return Number.isNaN(value) ? 0 : value * em;
}

/** Places the blot around the words: as wide as the longest line, plus some air. */
function measure({ face, ink, blot }: Layer): void {
  const style = getComputedStyle(ink);
  if (style.getPropertyValue("--blot").trim() === "face") return;
  const range = document.createRange();
  range.selectNodeContents(face);
  range.setEndBefore(ink);
  const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
  if (rects.length === 0) return;
  const box = ink.getBoundingClientRect();
  // A press scales the control; the blot is laid out in its own, unscaled pixels.
  const scale = ink.offsetWidth > 0 ? box.width / ink.offsetWidth : 1;
  const em = Number.parseFloat(style.fontSize);
  const x = length(style, "--air-x", em);
  const y = length(style, "--air-y", em);
  const left = (Math.min(...rects.map((r) => r.left)) - box.left) / scale - x;
  const right = (Math.max(...rects.map((r) => r.right)) - box.left) / scale + x;
  const top = (Math.min(...rects.map((r) => r.top)) - box.top) / scale - y;
  const bottom = (Math.max(...rects.map((r) => r.bottom)) - box.top) / scale + y;
  blot.style.inset = "auto";
  blot.style.left = `${left}px`;
  blot.style.top = `${top}px`;
  blot.style.width = `${right - left}px`;
  blot.style.height = `${bottom - top}px`;
}

function createLayer(el: HTMLElement): Layer | null {
  if (getComputedStyle(el).display === "inline") return null;
  const face = el.querySelector<HTMLElement>(":scope > .cap") ?? el;
  const ink = document.createElement(el.matches("a, .block") ? "div" : "span");
  ink.className = "ink";
  ink.setAttribute("aria-hidden", "true");
  const blot = document.createElement("span");
  blot.className = "ink-blot";
  ink.append(blot);
  // Without motion the colour simply lies under the control's own words, see motion.css.
  const plain = still.matches;
  for (const child of plain ? [] : face.childNodes) {
    const copy = copyNode(child);
    if (copy !== null) ink.append(copy);
  }
  face.append(ink);
  const layer: Layer = {
    face,
    ink,
    blot,
    watch: new MutationObserver((records) => {
      if (records.every((record) => ink.contains(record.target))) return;
      if (records.every((record) => record.target === face && record.type === "attributes")) return;
      // React clears the whole face when its only text changes.
      if (ink.parentNode !== face) face.append(ink);
      if (!plain) sync(face, ink, ink);
      measure(layer);
      layer.watch.takeRecords();
    }),
  };
  layer.watch.observe(face, {
    childList: true,
    characterData: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "d", "src", "style"],
  });
  layers.set(el, layer);
  measure(layer);
  return layer;
}

function removeLayer(el: HTMLElement): void {
  const layer = layers.get(el);
  if (layer === undefined) return;
  layer.watch.disconnect();
  layer.ink.remove();
  layers.delete(el);
}

/** Grows or closes the circle. An interrupted circle turns around from where it is now. */
function paint(el: HTMLElement, entering: boolean, point: Point | null): void {
  const existing = layers.get(el);
  const layer = existing ?? (entering ? createLayer(el) : null);
  if (layer === null) return;
  const { ink, blot } = layer;
  if (still.matches) {
    if (entering) ink.style.clipPath = "none";
    else removeLayer(el);
    return;
  }
  const box = ink.getBoundingClientRect();
  const area = blot.getBoundingClientRect();
  const scale = ink.offsetWidth > 0 ? box.width / ink.offsetWidth : 1;
  const inside = (value: number, from: number, to: number) => Math.max(from, Math.min(to, value));
  const px = inside(point?.x ?? area.left + area.width / 2, area.left, area.right);
  const py = inside(point?.y ?? area.top + area.height / 2, area.top, area.bottom);
  const r =
    Math.ceil(
      Math.hypot(
        Math.max(px - area.left, area.right - px),
        Math.max(py - area.top, area.bottom - py),
      ) / scale,
    ) + 6;
  const at = `${((px - box.left) / scale).toFixed(1)}px ${((py - box.top) / scale).toFixed(1)}px`;
  if (!circling(ink)) {
    ink.style.transitionProperty = "none";
    ink.style.clipPath = `circle(${entering ? 0 : r}px at ${at})`;
    void getComputedStyle(ink).clipPath;
    ink.style.removeProperty("transition-property");
  }
  ink.style.clipPath = `circle(${entering ? r : 0}px at ${at})`;
  // A tap shorter than a frame leaves nothing to close, so no transitionend would come.
  if (!entering && !circling(ink)) removeLayer(el);
}

function circling(ink: HTMLElement): boolean {
  return ink.getAnimations().some((animation) => animation instanceof CSSTransition);
}

interface Point {
  x: number;
  y: number;
}

function pointOf(event: Event): Point | null {
  return event instanceof PointerEvent ? { x: event.clientX, y: event.clientY } : null;
}

/**
 * One set of listeners for the whole site: hover, keyboard focus and touch open the circle of
 * colour, a press sinks the control, a click plays its own gesture. Controls that appear later
 * need no registration. Returns a function that removes everything.
 */
export function startEngine(gestures: readonly Gesture[]): () => void {
  const stop = new AbortController();
  const held = { over: null, focus: null, touch: null } as Record<
    "over" | "focus" | "touch",
    HTMLElement | null
  >;
  let down: HTMLElement | null = null;
  let labelled = Number.NEGATIVE_INFINITY;

  const each = (el: HTMLElement, run: (gesture: Gesture) => void) => {
    for (const gesture of gestures) if (el.matches(gesture.selector)) run(gesture);
  };

  const hold = (reason: keyof typeof held, next: HTMLElement | null, event: Event) => {
    const previous = held[reason];
    if (previous === next) return;
    // Controls that React has taken off the page never get to close their circle.
    for (const old of [...layers.keys()]) if (!old.isConnected) removeLayer(old);
    held[reason] = next;
    for (const el of [previous, next]) {
      if (el === null) continue;
      const on = Object.values(held).includes(el);
      if (on === el.hasAttribute("data-held")) continue;
      el.toggleAttribute("data-held", on);
      let point = pointOf(event);
      each(el, (gesture) => {
        const source = gesture.origin?.(el)?.getBoundingClientRect();
        if (source !== undefined) {
          point = { x: source.left + source.width / 2, y: source.top + source.height / 2 };
        }
      });
      paint(el, on, point);
      if (!still.matches) each(el, (gesture) => gesture.hold?.(el, on));
    }
  };

  const release = (event: Event) => {
    down?.removeAttribute("data-down");
    down = null;
    hold("touch", null, event);
  };

  const press = (el: HTMLElement, event: Event) => {
    release(event);
    down = el;
    el.setAttribute("data-down", "");
  };

  const on = <K extends keyof DocumentEventMap>(
    type: K,
    run: (event: DocumentEventMap[K]) => void,
  ) => document.addEventListener(type, run, { passive: true, signal: stop.signal });

  on("pointerover", (event) => {
    if (event.pointerType !== "touch") hold("over", controlOf(event.target), event);
  });
  on("pointerout", (event) => {
    if (event.pointerType !== "touch" && event.relatedTarget === null) hold("over", null, event);
  });
  on("pointerdown", (event) => {
    const el = controlOf(event.target);
    if (el === null || !event.isPrimary || event.button !== 0) return;
    press(el, event);
    if (event.pointerType === "touch") hold("touch", el, event);
  });
  on("pointerup", release);
  on("pointercancel", release);
  // Safari starts to drag a pressed link and never says that the press is over.
  on("dragstart", release);
  on("keydown", (event) => {
    if (event.repeat || (event.key !== "Enter" && event.key !== " ")) return;
    const el = controlOf(event.target);
    if (el !== null && (event.key === "Enter" || el.matches("button, label"))) press(el, event);
  });
  on("keyup", release);
  on("focusin", (event) => {
    const seen = event.target instanceof Element && event.target.matches(":focus-visible");
    hold("focus", seen ? controlOf(event.target) : null, event);
  });
  on("focusout", (event) => {
    hold("focus", null, event);
    if (down !== null && down === controlOf(event.target)) release(event);
  });
  on("click", (event) => {
    const el = controlOf(event.target);
    if (el === null || still.matches) return;
    // A click on a label is followed by a click on its input: one press, one gesture.
    if (el.matches("label")) {
      if (event.timeStamp - labelled < 100) return;
      labelled = event.timeStamp;
    }
    // React applies the new state in its own microtask, queued before this one.
    queueMicrotask(() => each(el, (gesture) => gesture.press?.(el)));
  });
  on("transitionend", (event) => {
    if (event.propertyName !== "clip-path" || !(event.target instanceof Element)) return;
    for (const [el, layer] of layers) {
      if (layer.ink === event.target && !el.hasAttribute("data-held")) removeLayer(el);
    }
  });
  window.addEventListener("blur", release, { signal: stop.signal });
  const calm = () => {
    if (!still.matches) return;
    for (const animation of document.getAnimations()) {
      if (animation.effect?.getComputedTiming().iterations === Number.POSITIVE_INFINITY) {
        animation.cancel();
      }
    }
  };
  still.addEventListener?.("change", calm, { signal: stop.signal });

  return () => {
    stop.abort();
    for (const el of [...layers.keys()]) removeLayer(el);
  };
}
