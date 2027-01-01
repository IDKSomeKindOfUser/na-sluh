"use client";

import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useTexts } from "@/i18n/client";
import { reducedMotion } from "@/motion/engine";
import { FOLD_EASING, FOLD_MS } from "./fold";
import { DownIcon } from "./icons";

const PHONE_QUERY = "(max-width: 740px)";

function isPhone(): boolean {
  return typeof window !== "undefined" && window.matchMedia(PHONE_QUERY).matches;
}

/**
 * On a phone the extra catalogue fields live behind a button; on wider screens and without
 * scripts the fields stay in place. The button opens them with the same height curve as Fold.
 */
export function FilterDisclosure({
  activeValues,
  children,
}: {
  activeValues: readonly string[];
  children: ReactNode;
}) {
  const t = useTexts();
  const rawId = useId();
  const panelId = `filter-fields-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const active = activeValues.filter((value) => value !== "");
  const activeCount = active.length;
  const activeKey = active.join("\u0000");
  const [open, setOpen] = useState(activeCount > 0);
  const [present, setPresent] = useState(activeCount > 0);
  const panelRef = useRef<HTMLDivElement>(null);
  const animationRef = useRef<Animation | null>(null);
  const initializedRef = useRef(false);
  const openRef = useRef(open);
  openRef.current = open;
  const presentRef = useRef(present);
  presentRef.current = present;
  const show = open || present;

  useEffect(() => {
    if (activeKey !== "") setOpen(true);
  }, [activeKey]);

  useLayoutEffect(() => {
    const el = panelRef.current;
    if (el === null) return;
    const stop = () => {
      const current = animationRef.current;
      animationRef.current = null;
      current?.cancel();
    };
    const reduced = reducedMotion();
    const phone = isPhone();

    if (!initializedRef.current) {
      initializedRef.current = true;
      el.style.overflow = "";
      el.inert = phone && !open;
      return;
    }

    if (!phone) {
      stop();
      el.style.overflow = "";
      el.inert = false;
      setPresent(open);
      return;
    }

    if (!open) {
      el.inert = true;
      if (!presentRef.current) return;
      const from = el.getBoundingClientRect().height;
      stop();
      if (reduced || from <= 0.5) {
        el.style.overflow = "";
        setPresent(false);
        return;
      }
      el.style.overflow = "clip";
      const animation = el.animate([{ height: `${from}px` }, { height: "0px" }], {
        duration: FOLD_MS,
        easing: FOLD_EASING,
        fill: "both",
      });
      animationRef.current = animation;
      animation.addEventListener("finish", () => {
        if (animationRef.current !== animation || openRef.current) return;
        animationRef.current = null;
        animation.cancel();
        el.style.overflow = "";
        setPresent(false);
      });
      return;
    }

    el.inert = false;
    const wasPresent = presentRef.current;
    const reversed = animationRef.current?.playState === "running";
    if (wasPresent && !reversed) {
      stop();
      el.style.overflow = "";
      return;
    }
    const from = reversed ? el.getBoundingClientRect().height : 0;
    stop();
    el.style.overflow = "";
    setPresent(true);
    if (reduced) return;
    const target = el.getBoundingClientRect().height;
    if (target <= 0.5) return;
    // Let the browser paint the natural layout before the height animation starts.
    void getComputedStyle(el).height;
    el.style.overflow = "clip";
    const animation = el.animate([{ height: `${from}px` }, { height: `${target}px` }], {
      duration: FOLD_MS,
      easing: FOLD_EASING,
      fill: "both",
    });
    animationRef.current = animation;
    animation.addEventListener("finish", () => {
      if (animationRef.current !== animation) return;
      animationRef.current = null;
      if (!openRef.current) return;
      animation.cancel();
      el.style.overflow = "";
    });
  }, [open]);

  useLayoutEffect(
    () => () => {
      animationRef.current?.cancel();
      animationRef.current = null;
    },
    [],
  );

  useEffect(() => {
    const query = window.matchMedia(PHONE_QUERY);
    const onChange = () => {
      const el = panelRef.current;
      if (el === null) return;
      if (query.matches) {
        el.inert = !openRef.current;
        return;
      }
      animationRef.current?.cancel();
      animationRef.current = null;
      el.style.overflow = "";
      el.inert = false;
      setPresent(openRef.current);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  return (
    <>
      <button
        type="button"
        className="filter-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <span>{activeCount > 0 ? t.filters.toggleCount(activeCount) : t.filters.toggle}</span>
        <DownIcon />
      </button>
      <div
        ref={panelRef}
        id={panelId}
        className="filter-fields"
        data-shown={show ? "true" : "false"}
      >
        <div className="filter-fields-inner">{children}</div>
      </div>
    </>
  );
}
