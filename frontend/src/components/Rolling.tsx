"use client";

import { useLayoutEffect, useRef } from "react";

/** Each digit strip holds 0–9 this many times, so a digit can spin past several cycles. */
const REPS = 4;
const STRIP = Array.from({ length: REPS * 10 }, (_, i) => i % 10);
const EASE = "cubic-bezier(0.16, 1, 0.3, 1)";

const offset = (index: number) => `translateY(-${(index / STRIP.length) * 100}%)`;

/**
 * Slot-machine number. Every digit is a strip of 0–9 repeated; when the text
 * appears or changes, each digit jumps to a random spot in the first cycle and
 * spins down to its real value in the last cycle, settling left to right.
 * Screen readers and copy/paste get the plain text; reduced motion shows the
 * final value with no spin.
 */
export function Rolling({ text, className = "", delay = 0 }: { text: string; className?: string; delay?: number }) {
  const rowRef = useRef<HTMLSpanElement>(null);
  const chars = Array.from(text);

  // Runs before paint, so the final value never flashes before the spin.
  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const strips = Array.from(row.querySelectorAll<HTMLElement>(".odo-strip"));

    // Reduced motion: no sliding. Digits flick through random values in place
    // and settle left to right, so the change is still visible.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const start = performance.now();
      const settleAt = strips.map((_, i) => delay + 350 + i * 90);
      let timer = 0;
      const tick = () => {
        const now = performance.now() - start;
        strips.forEach((strip, i) => {
          strip.style.transition = "none";
          strip.style.transform = offset(now >= settleAt[i] ? Number(strip.dataset.target) : Math.floor(Math.random() * 10));
        });
        if (now < settleAt[settleAt.length - 1]) timer = window.setTimeout(tick, 55);
      };
      tick(); // first random frame before paint
      return () => {
        window.clearTimeout(timer);
        strips.forEach((strip) => (strip.style.transform = offset(Number(strip.dataset.target))));
      };
    }

    strips.forEach((strip) => {
      strip.style.transition = "none";
      strip.style.transform = offset(Math.floor(Math.random() * 10));
    });
    // Commit the random start positions before animating to the targets.
    void row.getBoundingClientRect();
    strips.forEach((strip, i) => {
      const target = Number(strip.dataset.target);
      const duration = 900 + i * 110 + Math.random() * 160;
      strip.style.transition = `transform ${Math.round(duration)}ms ${EASE} ${delay}ms`;
      strip.style.transform = offset(target);
    });
  }, [text, delay]);

  return (
    <span className={`odo relative ${className}`}>
      {/* Selectable, copyable and read by screen readers; the strips are visual only. */}
      <span className="absolute inset-0 overflow-hidden whitespace-nowrap text-transparent selection:bg-accent-soft">{text}</span>
      <span ref={rowRef} aria-hidden="true" className="odo-row">
        {chars.map((ch, i) => {
          // Key from the right so units stay put when the number grows a digit.
          const key = chars.length - i;
          if (!/\d/.test(ch)) return <span key={key}>{ch}</span>;
          const target = (REPS - 1) * 10 + Number(ch);
          return (
            <span key={key} className="odo-digit">
              <span className="odo-strip" data-target={target} style={{ transform: offset(target) }}>
                {STRIP.map((d, j) => (
                  <span key={j}>{d}</span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
