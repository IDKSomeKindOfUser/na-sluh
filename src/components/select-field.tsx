"use client";

import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { DownIcon } from "./icons";

export interface SelectFieldOption {
  value: string;
  label: string;
}

interface SelectFieldProps {
  name: string;
  label: string;
  value: string;
  options: readonly SelectFieldOption[];
  onChange: (value: string) => void;
}

type Phase = "closed" | "opening" | "open" | "closing";

interface Placement {
  up: boolean;
  top: number;
  bottom: number;
  maxHeight: number;
}

const GAP = 6;
const SAFE = 8;
const CLOSE_MS = 180;
const TYPEAHEAD_MS = 500;
const OPTION_HEIGHT = 44;

function reducedMotion(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function SelectField({ name, label, value, options, onChange }: SelectFieldProps) {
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
  phaseRef.current = phase;
  const [activeIndex, setActiveIndex] = useState(0);
  const [placement, setPlacement] = useState<Placement>({
    up: false,
    top: 0,
    bottom: 0,
    maxHeight: 380,
  });

  const setPhase = useCallback((next: Phase | ((prev: Phase) => Phase)) => {
    setPhaseState(next);
  }, []);

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );

  const activate = useCallback(
    (index: number, viaPointer: boolean) => {
      const clamped = Math.max(0, Math.min(options.length - 1, index));
      const option = panelRef.current?.children[clamped];
      if (!viaPointer && option instanceof HTMLElement) {
        option.style.removeProperty("--x");
        option.style.removeProperty("--y");
      }
      activeRef.current = clamped;
      setActiveIndex(clamped);
    },
    [options.length],
  );

  const openPanel = useCallback(() => {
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
    typeaheadRef.current = { buffer: "", time: 0 };
    setPhase((prev) => {
      if (prev === "closed") return reducedMotion() ? "open" : "opening";
      if (prev === "closing") return "open";
      return prev;
    });
  }, [options, value, setPhase]);

  const closePanel = useCallback(
    (refocusOnSelect: boolean) => {
      setPhase((prev) => {
        if (prev === "closed" || prev === "closing") return prev;
        return reducedMotion() ? "closed" : "closing";
      });
      if (refocusOnSelect) selectRef.current?.focus({ preventScroll: true });
    },
    [setPhase],
  );

  const choose = useCallback(
    (index: number) => {
      const option = options[index];
      if (option === undefined) return;
      const changed = option.value !== value;
      closePanel(true);
      if (changed) onChange(option.value);
    },
    [options, value, onChange, closePanel],
  );

  // Let the browser paint the initial closed state of the panel once, then move it to open.
  useLayoutEffect(() => {
    if (phase !== "opening") return;
    const panel = panelRef.current;
    if (panel === null) return;
    void panel.getBoundingClientRect();
    setPhase("open");
  }, [phase, setPhase]);

  useLayoutEffect(() => {
    if (phase === "closed") return;
    const panel = panelRef.current;
    if (panel === null) return;
    if (phase === "opening" || phase === "open") {
      if (document.activeElement !== panel) panel.focus({ preventScroll: true });
    }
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

  useEffect(() => {
    if (phase !== "closing") return;
    const timer = window.setTimeout(() => setPhase("closed"), CLOSE_MS + 40);
    return () => window.clearTimeout(timer);
  }, [phase, setPhase]);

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
    if (current === "opening" || current === "open") {
      closePanel(true);
    } else if (current === "closed" || current === "closing") {
      openPanel();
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
    openPanel();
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

  const open = phase === "opening" || phase === "open";

  return (
    <div ref={wrapRef} className={open ? "select-field is-open" : "select-field"}>
      <label>
        {label}
        <span className="field">
          <select
            ref={selectRef}
            name={name}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onPointerDown={onSelectPointerDown}
            onMouseDown={onSelectMouseDown}
            onKeyDown={onSelectKeyDown}
          >
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <DownIcon />
        </span>
      </label>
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
                style={{ "--i": Math.min(index, 7) } as CSSProperties}
                onPointerEnter={(event) => {
                  if (event.pointerType === "touch") return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  event.currentTarget.style.setProperty("--x", `${event.clientX - rect.left}px`);
                  event.currentTarget.style.setProperty("--y", `${event.clientY - rect.top}px`);
                  if (activeRef.current !== index) {
                    activeRef.current = index;
                    setActiveIndex(index);
                  }
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(index)}
              >
                <span className="option-check" aria-hidden="true">
                  {selected ? (
                    <svg aria-hidden="true" viewBox="0 0 16 16">
                      <path d="M3.2 8.4 6.4 11.6 12.8 4.6" />
                    </svg>
                  ) : null}
                </span>
                <span className="option-label">{option.label}</span>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
