"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type MouseEvent, useEffect, useRef } from "react";
import { useLang, useTexts } from "@/i18n/client";
import { localPath } from "@/i18n/lang";
import { cue, ease, type Spring, spring } from "@/motion/spring";

const LINE =
  "M116 106 C185 106 192 4 255 34 C302 58 236 159 213 123 C190 88 340 9 364 62 C386 116 232 147 255 85 C283 8 346 159 409 106 Q442 85 436 106 C419 159 334 113 316 73 C302 41 417 8 399 65 S295 144 287 112 Q282 92 341 106 T505 106";

// Winding takes about 0.9 s; the trip starts a touch before the last frame so the next page
// lands right as the tape tucks into the reel.
const NAVIGATE_AT = 0.72;
const WIND_SECONDS = 0.85;

interface Winding {
  pull: Spring;
  queue: ReturnType<typeof cue>;
}

/** The empty search result: the tangled tape, and a reset that winds it into the reel. */
export function Tangle() {
  const router = useRouter();
  const lang = useLang();
  const t = useTexts();
  const catalogHref = localPath(lang, "/catalog");
  const svgRef = useRef<SVGSVGElement>(null);
  const winding = useRef<Winding | null>(null);
  const leaving = useRef(false);

  useEffect(() => {
    const svg = svgRef.current;
    if (svg === null) return;
    const knot = svg.querySelector<SVGGElement>(".knot");
    const strand = svg.querySelector<SVGGElement>(".strand");
    const coil = svg.querySelector<SVGGElement>(".coil");
    const wound = svg.querySelector<SVGCircleElement>(".wound");
    if (knot === null || strand === null || coil === null || wound === null) return;

    const paint = (t: number) => {
      const straight = ease(t, 0, 0.7);
      const roll = ease(t, 0.52, 1);
      knot.style.transform = `scaleY(${(1 - 0.999 * straight).toFixed(4)})`;
      strand.style.transform = `scaleX(${(1 - 0.99 * roll).toFixed(4)})`;
      strand.style.opacity = String(1 - ease(roll, 0.94, 1));
      coil.style.transform = `rotate(${(-650 * roll - 68 * straight).toFixed(2)}deg)`;
      wound.style.transform = `scale(${(0.68 + 0.32 * roll).toFixed(4)})`;
    };

    const pull = spring(paint, 0, WIND_SECONDS, 0.9);
    paint(0);
    const queue = cue();
    winding.current = { pull, queue };
    router.prefetch(catalogHref);

    return () => {
      pull.stop();
      queue.stop();
      winding.current = null;
    };
  }, [router, catalogHref]);

  const reset = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const current = winding.current;
    if (current === null) return;
    event.preventDefault();
    if (leaving.current) return;
    leaving.current = true;
    current.pull.to(1);
    current.queue.play([[NAVIGATE_AT, () => router.push(catalogHref, { scroll: false })]]);
  };

  return (
    <div className="tangle">
      <svg ref={svgRef} className="tangle-drawing" viewBox="0 0 530 164" aria-hidden="true">
        <g className="strand">
          <g className="knot">
            <path d={LINE} strokeWidth={9} />
            <path d={LINE} stroke="var(--accent)" strokeWidth={3} />
          </g>
        </g>
        <g className="coil">
          <circle cx="65" cy="76" r="61" fill="var(--paper)" stroke="var(--black)" />
          <circle className="wound" cx="65" cy="76" r="54" fill="var(--black)" stroke="none" />
          {[0, 120, 240].map((angle) => (
            <path
              key={angle}
              transform={`rotate(${angle} 65 76)`}
              d="M56 35Q65 26 74 35L71 53Q65 56 59 53Z"
              fill="var(--paper)"
              stroke="var(--black)"
              strokeWidth={2}
            />
          ))}
          <circle cx="65" cy="76" r="19" fill="var(--accent)" stroke="var(--black)" />
          <circle cx="65" cy="76" r="8" fill="var(--black)" stroke="none" />
        </g>
      </svg>
      <Link className="action tangle-reset" href={catalogHref} prefetch onClick={reset}>
        <span className="cap">{t.tangle.reset}</span>
      </Link>
    </div>
  );
}
