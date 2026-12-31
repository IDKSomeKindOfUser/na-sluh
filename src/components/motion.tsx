"use client";

import { useEffect } from "react";
import { startEngine } from "@/motion/engine";
import { gestures as cards } from "@/motion/gestures/cards";
import { gestures as controls } from "@/motion/gestures/controls";
import { gestures as deck } from "@/motion/gestures/deck";
import { gestures as keys } from "@/motion/gestures/keys";
import { gestures as logo } from "@/motion/gestures/logo";
import { gestures as marks } from "@/motion/gestures/marks";

/** Hover, press and click motion of every control on the site. */
export function Motion() {
  useEffect(() => startEngine([...logo, ...keys, ...cards, ...marks, ...controls, ...deck]), []);
  return null;
}
