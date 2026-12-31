"use client";

import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { reducedMotion } from "@/motion/engine";
import { move, OUT } from "@/motion/moves";
import { DownIcon } from "./icons";

export interface SelectFieldOption {
  value: string;
  label: string;
  /** Marks a label that stays in Russian on an English page. */
  lang?: "ru";
}

interface SelectFieldProps {
  name: string;
  label: string;
  value: string;
  options: readonly SelectFieldOption[];
  onChange: (value: string) => void;
  /** Shown instead of the label and the field: the select lies over it unseen. */
  face?: ReactNode;
}

type Phase = "closed" | "open" | "closing";

interface Placement {
  up: boolean;
  end: boolean;
  top: number;
  bottom: number;
  maxHeight: number;
}

const GAP = 6;
const SAFE = 8;
const OPEN_MS = 320;
const CLOSE_MS = 260;
const OPTION_MS = 175;
const STAGGER_MS = 35;
/** A long list does not keep its last options waiting. */
const STAGGERED = 8;
const CHECK_MS = 140;
const CLOSE_EASING = "cubic-bezier(.4, 0, .2, 1)";
const OPEN_CLIP = "inset(-12px -12px -16px -12px)";
const TYPEAHEAD_MS = 500;
const OPTION_HEIGHT = 44;

export function SelectField({ name, label, value, options, onChange, face }: SelectFieldProps) {
  const rawId = useId();
  const baseId = `select-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const listId = `${baseId}-list`;
  const optionId = (index: number) => `${baseId}-option-${index}`;

  const wrapRef = useRef<HTMLDivElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef(0);
  const pointerTypeRef = useRef<string | null>(null);
  const typeaheadRef = useRef({ buffer: "", time: 0 });

  const [phase, setPhaseState] = useState<Phase>("closed");
  const phaseRef = useRef<Phase>("closed");
  const applyPhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);
  const [activeIndex, setActiveIndex] = useState(0);
  const [keyboardMode, setKeyboardMode] = useState(false);
  const [placement, setPlacement] = useState<Placement>({
    up: false,
    end: false,
    top: 0,
    bottom: 0,
    maxHeight: 380,
  });
  const upRef = useRef(false);
  upRef.current = placement.up;
  const optionsCountRef = useRef(options.length);
  optionsCountRef.current = options.length;
  const openFreshRef = useRef(false);
  const closeDelayRef = useRef(0);
  const closeTokenRef = useRef(0);

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );

  const activate = useCallback(
    (index: number, viaPointer: boolean) => {
      const clamped = Math.max(0, Math.min(options.length - 1, index));
      activeRef.current = clamped;
      setActiveIndex(clamped);
      setKeyboardMode(!viaPointer);
    },
    [options.length],
  );

  const openPanel = useCallback(
    (keyboard: boolean) => {
      const select = selectRef.current;
      const wrap = wrapRef.current;
      if (select === null || wrap === null) return;
      const selectRect = select.getBoundingClientRect();
      const wrapRect = wrap.getBoundingClientRect();
      const roomBelow = Math.max(0, window.innerHeight - selectRect.bottom - GAP - SAFE);
      const roomAbove = Math.max(0, selectRect.top - GAP - SAFE);
      const estimate = Math.min(380, options.length * OPTION_HEIGHT + 12);
      const up = roomBelow < estimate && roomAbove > roomBelow;
      const maxHeight = Math.max(0, Math.min(380, up ? roomAbove : roomBelow));
      setPlacement({
        up,
        end: wrapRect.left + wrapRect.right > window.innerWidth,
        top: selectRect.bottom - wrapRect.top + GAP,
        bottom: wrapRect.bottom - selectRect.top + GAP,
        maxHeight,
      });
      const index = Math.max(
        0,
        options.findIndex((option) => option.value === value),
      );
      activeRef.current = index;
      setActiveIndex(index);
      setKeyboardMode(keyboard);
      typeaheadRef.current = { buffer: "", time: 0 };
      const current = phaseRef.current;
      if (current === "closed") {
        openFreshRef.current = true;
        applyPhase("open");
      } else if (current === "closing") {
        openFreshRef.current = false;
        applyPhase("open");
      }
    },
    [options, value, applyPhase],
  );

  const closePanel = useCallback(
    (refocusOnSelect: boolean, delay = 0) => {
      const current = phaseRef.current;
      if (current === "closed") {
        if (refocusOnSelect) selectRef.current?.focus({ preventScroll: true });
        return;
      }
      if (current === "closing") {
        if (refocusOnSelect) selectRef.current?.focus({ preventScroll: true });
        return;
      }
      if (reducedMotion()) {
        applyPhase("closed");
        if (refocusOnSelect) selectRef.current?.focus({ preventScroll: true });
        return;
      }
      closeDelayRef.current = delay;
      applyPhase("closing");
      if (refocusOnSelect) selectRef.current?.focus({ preventScroll: true });
    },
    [applyPhase],
  );

  const choose = useCallback(
    (index: number) => {
      const option = options[index];
      if (option === undefined) return;
      const changed = option.value !== value;
      if (changed) onChange(option.value);
      closePanel(true, CHECK_MS);
    },
    [options, value, onChange, closePanel],
  );

  // Scroll the active option into view before the panel starts folding out.
  useLayoutEffect(() => {
    if (phase !== "open") return;
    const panel = panelRef.current;
    if (panel === null) return;
    if (document.activeElement !== panel) panel.focus({ preventScroll: true });
    const option = panel.children[activeIndex];
    if (!(option instanceof HTMLElement)) return;
    const panelRect = panel.getBoundingClientRect();
    const optionRect = option.getBoundingClientRect();
    if (optionRect.top < panelRect.top) {
      panel.scrollTop -= panelRect.top - optionRect.top;
    } else if (optionRect.bottom > panelRect.bottom) {
      panel.scrollTop += optionRect.bottom - panelRect.bottom;
    }
  }, [activeIndex, phase]);

  // Fold the panel out and back. Every change of mind starts from the painted pose.
  useLayoutEffect(() => {
    closeTokenRef.current += 1;
    const token = closeTokenRef.current;
    if (phase === "closed") return;
    const panel = panelRef.current;
    if (panel === null) return;
    if (phase === "open") {
      const up = upRef.current;
      const closedClip = up ? "inset(100% 0 0 0)" : "inset(0 0 100% 0)";
      move(
        panel,
        [
          { clipPath: closedClip, transform: "scaleY(0.75)" },
          { clipPath: OPEN_CLIP, transform: "none" },
        ],
        { duration: OPEN_MS, easing: OUT },
      );
      if (openFreshRef.current) {
        openFreshRef.current = false;
        const count = Math.min(optionsCountRef.current, STAGGERED);
        const items = panel.querySelectorAll<HTMLElement>('[role="option"]');
        for (const [index, option] of [...items].entries()) {
          const offset = up ? 8 : -8;
          const delay = STAGGER_MS * Math.max(0, up ? count - 1 - index : Math.min(index, count));
          move(
            option,
            [
              { opacity: 0, transform: `translateY(${offset}px)` },
              { opacity: 1, transform: "none" },
            ],
            { duration: OPTION_MS, easing: OUT, delay },
          );
        }
      }
      return;
    }
    if (reducedMotion()) {
      applyPhase("closed");
      return;
    }
    const up = upRef.current;
    const closedClip = up ? "inset(100% 0 0 0)" : "inset(0 0 100% 0)";
    const delay = closeDelayRef.current;
    closeDelayRef.current = 0;
    const animation = move(
      panel,
      [
        { clipPath: OPEN_CLIP, transform: "none" },
        { clipPath: closedClip, transform: "scaleY(0.87)" },
      ],
      { duration: CLOSE_MS, easing: CLOSE_EASING, delay },
    );
    if (animation === undefined) {
      applyPhase("closed");
      return;
    }
    animation.finished.then(
      () => {
        if (closeTokenRef.current === token && phaseRef.current === "closing") {
          applyPhase("closed");
        }
      },
      () => {},
    );
  }, [phase, applyPhase]);

  useEffect(() => {
    if (phase === "closed") return;
    const onPointerDown = (event: PointerEvent) => {
      const wrap = wrapRef.current;
      const target = event.target;
      if (wrap !== null && target instanceof Node && wrap.contains(target)) return;
      closePanel(false);
    };
    const onWindowChange = () => closePanel(false);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("blur", onWindowChange);
    window.addEventListener("resize", onWindowChange);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("blur", onWindowChange);
      window.removeEventListener("resize", onWindowChange);
    };
  }, [phase, closePanel]);

  const onSelectPointerDown = (event: ReactPointerEvent<HTMLSelectElement>) => {
    pointerTypeRef.current = event.pointerType;
  };

  const onSelectMouseDown = (event: ReactMouseEvent<HTMLSelectElement>) => {
    if (event.button !== 0) return;
    if (pointerTypeRef.current === "touch") return;
    const native = event.nativeEvent as MouseEvent & { pointerType?: string };
    const pointerType = native.pointerType || pointerTypeRef.current || "mouse";
    if (pointerType !== "mouse" && pointerType !== "pen") return;
    event.preventDefault();
    const current = phaseRef.current;
    if (current === "open") {
      closePanel(true);
    } else if (current === "closed" || current === "closing") {
      openPanel(false);
    }
  };

  const onSelectKeyDown = (event: ReactKeyboardEvent<HTMLSelectElement>) => {
    if (event.ctrlKey || event.metaKey) return;
    const key = event.key;
    const opens =
      key === " " ||
      key === "Enter" ||
      key === "F4" ||
      (event.altKey && (key === "ArrowDown" || key === "ArrowUp"));
    if (!opens) return;
    event.preventDefault();
    openPanel(true);
  };

  const pageSize = () => {
    const panel = panelRef.current;
    if (panel === null) return 1;
    const first = panel.children[0];
    const height = first instanceof HTMLElement ? first.offsetHeight : OPTION_HEIGHT;
    return Math.max(1, Math.floor(panel.clientHeight / Math.max(1, height)));
  };

  const onPanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") {
      closePanel(true);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closePanel(true);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      choose(activeRef.current);
      return;
    }
    const current = activeRef.current;
    let next: number | null = null;
    switch (event.key) {
      case "ArrowDown":
        next = Math.min(options.length - 1, current + 1);
        break;
      case "ArrowUp":
        next = Math.max(0, current - 1);
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = options.length - 1;
        break;
      case "PageDown":
        next = Math.min(options.length - 1, current + pageSize());
        break;
      case "PageUp":
        next = Math.max(0, current - pageSize());
        break;
      default:
        break;
    }
    if (next !== null) {
      event.preventDefault();
      activate(next, false);
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = performance.now();
      const typed = typeaheadRef.current;
      if (typed.buffer === "" || now - typed.time > TYPEAHEAD_MS) typed.buffer = "";
      typed.buffer += event.key.toLocaleLowerCase("ru");
      typed.time = now;
      const query = typed.buffer;
      const matches = (index: number) =>
        (options[index]?.label ?? "").toLocaleLowerCase("ru").startsWith(query);
      const start = query.length === 1 ? (current + 1) % options.length : current;
      for (let step = 0; step < options.length; step++) {
        const index = (start + step) % options.length;
        if (matches(index)) {
          activate(index, false);
          break;
        }
      }
      event.preventDefault();
    }
  };

  const open = phase === "open";

  const select = (
    <select
      aria-label={face === undefined ? undefined : label}
      ref={selectRef}
      id={`${baseId}-native`}
      name={name}
      value={value}
      aria-haspopup="listbox"
      aria-expanded={open}
      aria-controls={phase !== "closed" ? listId : undefined}
      onChange={(event) => onChange(event.target.value)}
      onPointerDown={onSelectPointerDown}
      onMouseDown={onSelectMouseDown}
      onKeyDown={onSelectKeyDown}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value} lang={option.lang}>
          {option.label}
        </option>
      ))}
    </select>
  );

  return (
    <div ref={wrapRef} className={open ? "select-field is-open" : "select-field"}>
      {face === undefined ? (
        <label htmlFor={`${baseId}-native`}>
          {label}
          <span className="field">
            {select}
            <DownIcon />
          </span>
        </label>
      ) : (
        <label className="dk pick" htmlFor={`${baseId}-native`}>
          <span className="cap" aria-hidden="true">
            {face}
          </span>
          {select}
        </label>
      )}
      {phase !== "closed" ? (
        <div
          ref={panelRef}
          id={listId}
          className="options"
          role="listbox"
          aria-label={label}
          aria-activedescendant={options[activeIndex] ? optionId(activeIndex) : undefined}
          tabIndex={-1}
          data-state={phase}
          data-up={placement.up ? "true" : undefined}
          data-end={placement.end ? "true" : undefined}
          style={{
            top: placement.up ? undefined : placement.top,
            bottom: placement.up ? placement.bottom : undefined,
            maxHeight: placement.maxHeight,
          }}
          onKeyDown={onPanelKeyDown}
        >
          {options.map((option, index) => {
            const selected = index === selectedIndex;
            return (
              // biome-ignore lint/a11y/useFocusableInteractive: the listbox keeps focus and points with aria-activedescendant
              // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard choosing is handled by the listbox
              <div
                key={option.value}
                id={optionId(index)}
                role="option"
                aria-selected={selected}
                data-active={index === activeIndex ? "true" : undefined}
                data-key={index === activeIndex && keyboardMode ? "true" : undefined}
                onPointerEnter={(event) => {
                  if (event.pointerType === "touch") return;
                  if (activeRef.current !== index || keyboardMode) {
                    activeRef.current = index;
                    setActiveIndex(index);
                    setKeyboardMode(false);
                  }
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(index)}
              >
                <span className="option-check" aria-hidden="true">
                  <svg aria-hidden="true" viewBox="0 0 16 16">
                    <path d="M3.2 8.4 6.4 11.6 12.8 4.6" />
                  </svg>
                </span>
                <span className="option-label" lang={option.lang}>
                  {option.label}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
