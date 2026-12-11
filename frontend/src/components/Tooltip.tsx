"use client";

import { useEffect, useRef } from "react";

const GAP = 8;
const EDGE = 8;
const HOVER_DELAY = 350;

/**
 * One tooltip for the whole app. Any element with `data-tip` gets it on hover
 * (after a short delay) or on keyboard focus. It lives in the top layer
 * (manual popover), so cards with overflow hidden, the sticky rail or open
 * dialogs never clip or cover it, and it is kept inside the viewport.
 * `data-tip-side="right"` prefers the right side (the icon rail); everything
 * else prefers below and flips above when there is no room.
 */
export function TooltipLayer() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const tip = ref.current;
    if (!tip) return;
    let timer: number | undefined;
    let current: HTMLElement | null = null;

    const place = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      const w = tip.offsetWidth;
      const h = tip.offsetHeight;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let x: number;
      let y: number;

      if (el.dataset.tipSide === "right" && r.right + GAP + w <= vw - EDGE) {
        x = r.right + GAP;
        y = r.top + r.height / 2 - h / 2;
      } else {
        x = r.left + r.width / 2 - w / 2;
        y = r.bottom + GAP;
        if (y + h > vh - EDGE) y = r.top - GAP - h;
      }

      x = Math.min(Math.max(EDGE, x), vw - EDGE - w);
      y = Math.min(Math.max(EDGE, y), vh - EDGE - h);
      tip.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
    };

    const show = (el: HTMLElement) => {
      const text = el.dataset.tip;
      if (!text) return;
      current = el;
      tip.textContent = text;
      if (!tip.matches(":popover-open")) tip.showPopover();
      place(el);
      tip.dataset.visible = "true";
    };

    const hide = () => {
      window.clearTimeout(timer);
      current = null;
      tip.dataset.visible = "false";
      if (tip.matches(":popover-open")) tip.hidePopover();
    };

    const targetOf = (e: Event) => (e.target instanceof Element ? (e.target.closest("[data-tip]") as HTMLElement | null) : null);

    const onOver = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const el = targetOf(e);
      if (!el || el === current) return;
      window.clearTimeout(timer);
      if (current) {
        show(el);
        return;
      }
      timer = window.setTimeout(() => show(el), HOVER_DELAY);
    };

    const onOut = (e: PointerEvent) => {
      const el = targetOf(e);
      if (!el) return;
      const to = e.relatedTarget instanceof Element ? e.relatedTarget.closest("[data-tip]") : null;
      if (to === el) return;
      hide();
    };

    const onFocus = (e: FocusEvent) => {
      const el = targetOf(e);
      if (el && el.matches(":focus-visible")) show(el);
    };

    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointerout", onOut);
    document.addEventListener("pointerdown", hide);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", hide);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerout", onOut);
      document.removeEventListener("pointerdown", hide);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, []);

  return <div ref={ref} popover="manual" role="tooltip" aria-hidden="true" className="tooltip" data-visible="false" />;
}
