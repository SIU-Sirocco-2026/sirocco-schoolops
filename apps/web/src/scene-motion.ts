// SPDX-License-Identifier: Apache-2.0
import { useLayoutEffect, useRef, type RefObject } from "react";

export function motionDuration(value: string, fallback = 240) {
  const token = value.trim();
  const amount = Number.parseFloat(token);
  if (!Number.isFinite(amount)) return fallback;
  return token.endsWith("ms") ? amount : token.endsWith("s") ? amount * 1000 : fallback;
}

/** Scene changes never delay the DOM update or move keyboard focus. */
export function motionAllowed(node: HTMLElement) {
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
    document.documentElement.dataset.motionInput !== "keyboard" &&
    !node.closest(".workspace-modern")?.querySelector(":focus-visible");
}

export function useMotionInput() {
  useLayoutEffect(() => {
    const pointer = () => { document.documentElement.dataset.motionInput = "pointer"; };
    const keyboard = () => { document.documentElement.dataset.motionInput = "keyboard"; };
    document.addEventListener("pointerdown", pointer, true);
    document.addEventListener("keydown", keyboard, true);
    return () => { document.removeEventListener("pointerdown", pointer, true); document.removeEventListener("keydown", keyboard, true); };
  }, []);
}

export function useSceneMotion(
  target: RefObject<HTMLDivElement | null>,
  scene: string | number,
  axis: "x" | "y" = "x",
  enabled = true,
) {
  const previous = useRef(scene);
  const running = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    if (!enabled) { previous.current = scene; running.current?.cancel(); return; }
    if (previous.current === scene) return;
    const direction = typeof scene === "number" && typeof previous.current === "number"
      ? Math.sign(scene - previous.current) || 1 : 1;
    previous.current = scene;
    const node = target.current;
    if (!node) return;
    const interrupted = running.current?.playState === "running";
    const style = getComputedStyle(node);
    const from = interrupted ? { transform: style.transform, opacity: style.opacity }
      : { transform: axis === "x" ? `translateX(${direction * 24}px)` : `translateY(${direction * 18}px)`, opacity: 0.45 };
    running.current?.cancel();
    if (!motionAllowed(node)) return;
    running.current = node.animate([from, { transform: "none", opacity: 1 }], {
      duration: motionDuration(style.getPropertyValue("--motion-reveal")),
      easing: "cubic-bezier(0.23, 1, 0.32, 1)",
    });
  }, [scene, axis, target, enabled]);
  useLayoutEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const stop = () => running.current?.cancel();
    reduce.addEventListener("change", stop);
    window.addEventListener("keydown", stop);
    return () => {
      stop();
      reduce.removeEventListener("change", stop);
      window.removeEventListener("keydown", stop);
    };
  }, []);
}

/** The accessible value is already true; only the painted rail interpolates. */
export function useProgressFill(target: RefObject<HTMLSpanElement | null>, ratio: number, pending = false) {
  const previous = useRef<number | null>(null);
  const running = useRef<Animation | null>(null);
  const visibility = useRef<IntersectionObserver | null>(null);
  useLayoutEffect(() => {
    if (pending) return;
    const from = previous.current ?? 0;
    previous.current = ratio;
    const node = target.current;
    if (!node || from === ratio) return;
    const interrupted = ["running", "paused"].includes(running.current?.playState || "");
    const transform = interrupted ? getComputedStyle(node).transform : `scaleX(${from})`;
    running.current?.cancel();
    visibility.current?.disconnect();
    if (!motionAllowed(node)) return;
    running.current = node.animate([{ transform }, { transform: `scaleX(${ratio})` }], {
      duration: 240, easing: "cubic-bezier(0.23, 1, 0.32, 1)",
    });
    // Observe the fixed track: scaleX(0) gives the fill a zero-area intersection.
    const track = node.parentElement || node;
    const box = track.getBoundingClientRect();
    if (box.bottom < 0 || box.top > window.innerHeight) {
      running.current.pause();
      visibility.current = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          running.current?.play();
          visibility.current?.disconnect();
        }
      });
      visibility.current.observe(track);
    }
  }, [ratio, pending, target]);
  useLayoutEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const stop = () => { running.current?.cancel(); visibility.current?.disconnect(); };
    preference.addEventListener("change", stop);
    window.addEventListener("keydown", stop);
    return () => { stop(); preference.removeEventListener("change", stop); window.removeEventListener("keydown", stop); };
  }, []);
}
