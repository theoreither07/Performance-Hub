"use client";

import * as React from "react";

/**
 * Drag mit Long-Press auf Touch: Finger kurz festhalten (holdMs) -> Block "hebt ab"
 * (Vibration), danach verschiebt Ziehen den Block statt die Seite zu scrollen.
 * Bewegt sich der Finger vorher, bleibt es ein normaler Scroll.
 * Maus: Ziehen startet wie bisher nach 5 px Bewegung, ohne Wartezeit.
 */
export function useLongPressDrag(opts: {
  enabled: boolean;
  holdMs?: number;
  onActivate?: () => void;
  onDrag: (p: { clientX: number; clientY: number; dx: number; dy: number }) => void;
  onDrop: (commit: boolean) => void;
}) {
  const { enabled, holdMs = 350 } = opts;
  const cb = React.useRef(opts);
  cb.current = opts;

  const st = React.useRef<{
    id: number; x: number; y: number; touch: boolean; active: boolean; timer: number | null;
  } | null>(null);
  const suppressClick = React.useRef(false);
  const [pressing, setPressing] = React.useState(false);
  const [active, setActive] = React.useState(false);
  const elRef = React.useRef<HTMLElement | null>(null);

  const activate = () => {
    const s = st.current;
    if (!s || s.active) return;
    s.active = true;
    setActive(true);
    setPressing(false);
    if (s.touch && typeof navigator !== "undefined" && "vibrate" in navigator) {
      try { navigator.vibrate(15); } catch { /* egal */ }
    }
    cb.current.onActivate?.();
  };

  const clear = (commit: boolean) => {
    const s = st.current;
    st.current = null;
    if (s?.timer) window.clearTimeout(s.timer);
    setPressing(false);
    if (s?.active) {
      setActive(false);
      suppressClick.current = true;
      window.setTimeout(() => { suppressClick.current = false; }, 60);
      cb.current.onDrop(commit);
    }
  };

  // Nicht-passiver touchmove-Listener: verhindert das Scrollen, solange ein Block "gehalten" wird.
  React.useEffect(() => {
    const el = elRef.current;
    if (!el || !enabled) return;
    const onTouchMove = (e: TouchEvent) => {
      if (st.current?.active && e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => el.removeEventListener("touchmove", onTouchMove);
  }, [enabled]);

  React.useEffect(() => () => { if (st.current?.timer) window.clearTimeout(st.current.timer); }, []);

  const bind = {
    ref: (el: HTMLElement | null) => { elRef.current = el; },
    onPointerDown: (e: React.PointerEvent) => {
      if (!enabled || (e.pointerType === "mouse" && e.button !== 0)) return;
      const touch = e.pointerType !== "mouse";
      st.current = { id: e.pointerId, x: e.clientX, y: e.clientY, touch, active: false, timer: null };
      if (touch) {
        setPressing(true);
        st.current.timer = window.setTimeout(activate, holdMs);
      } else {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      }
    },
    onPointerMove: (e: React.PointerEvent) => {
      const s = st.current;
      if (!s || e.pointerId !== s.id) return;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      if (!s.active) {
        const moved = Math.abs(dx) > 6 || Math.abs(dy) > 6;
        if (s.touch) {
          // Vor Ablauf der Haltezeit bewegt -> das ist Scrollen, kein Drag.
          if (moved) clear(false);
          return;
        }
        if (!moved) return;
        activate();
      }
      if (s.touch && !(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) {
        try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* egal */ }
      }
      cb.current.onDrag({ clientX: e.clientX, clientY: e.clientY, dx, dy });
    },
    onPointerUp: () => clear(true),
    onPointerCancel: () => clear(false),
    // Long-Press-Kontextmenue (Android) / Callout (iOS) unterdruecken
    onContextMenu: (e: React.MouseEvent) => { if (enabled && st.current) e.preventDefault(); },
  };

  /** Im onClick aufrufen: true, wenn der Klick eigentlich ein Drop war. */
  const wasDrag = () => suppressClick.current;

  return { bind, active, pressing, wasDrag };
}

/** Styles fuer Long-Press-Ziele: kein Textmarkieren/Callout, Scrollen bleibt erlaubt. */
export const longPressStyle: React.CSSProperties = {
  touchAction: "manipulation",
  userSelect: "none",
  WebkitUserSelect: "none",
  WebkitTouchCallout: "none",
};
