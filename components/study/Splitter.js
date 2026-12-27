"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cx } from "./ui.js";

export const DEFAULT_SIZES = { writing: 0.4, notes: 0.5 };
export const LIMITS = { writing: [0.25, 0.7], notes: [0.2, 0.8] };
export const MIN_PX = { lecture: 360, writing: 320, notes: 120, ai: 180 }; // never smaller than this
export const HANDLE_PX = 10;
const KEY_STEP = 0.02;
const LOG_AFTER_MS = 800;
const storeKey = (sessionId) => `studylog:panels:${sessionId}`;

const clamp = (value, [low, high]) => Math.min(high, Math.max(low, value));
const round = (n) => Math.round(n * 1000) / 1000;

function load(sessionId) {
  try {
    const stored = JSON.parse(
      sessionStorage.getItem(storeKey(sessionId)) ?? "null",
    );
    if (!stored) return DEFAULT_SIZES;
    return {
      writing: clamp(
        Number(stored.writing) || DEFAULT_SIZES.writing,
        LIMITS.writing,
      ),
      notes: clamp(Number(stored.notes) || DEFAULT_SIZES.notes, LIMITS.notes),
    };
  } catch {
    return DEFAULT_SIZES;
  }
}

export function usePanelSizes(sessionId, log) {
  const [sizes, setSizes] = useState(DEFAULT_SIZES);
  const sizesRef = useRef(sizes);
  const logged = useRef(null);
  const timer = useRef(null);
  sizesRef.current = sizes;

  useEffect(() => {
    if (sessionId) setSizes((logged.current = load(sessionId)));
  }, [sessionId]);

  const move = useCallback((changes) => {
    setSizes((now) => ({
      writing:
        changes.writing === undefined
          ? now.writing
          : clamp(changes.writing, LIMITS.writing),
      notes:
        changes.notes === undefined
          ? now.notes
          : clamp(changes.notes, LIMITS.notes),
    }));
  }, []);

  const done = useCallback(
    (wait = 0) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        const now = sizesRef.current;
        try {
          sessionStorage.setItem(storeKey(sessionId), JSON.stringify(now));
        } catch {}
        const before = logged.current;
        if (
          before &&
          round(before.writing) === round(now.writing) &&
          round(before.notes) === round(now.notes)
        )
          return;
        logged.current = now;
        log("marker", {
          target: "page",
          label: "layout",
          writingShare: round(now.writing),
          notesShare: round(now.notes),
        });
      }, wait);
    },
    [sessionId, log],
  );

  useEffect(() => () => clearTimeout(timer.current), []);

  const reset = useCallback(
    (key) => {
      move({ [key]: DEFAULT_SIZES[key] });
      done();
    },
    [move, done],
  );

  return useMemo(
    () => ({
      sizes,
      move,
      done,
      reset,
      // fr instead of %, so the handle's own width is shared out correctly
      columns: `minmax(0, ${round(1 - sizes.writing) * 1000}fr) ${HANDLE_PX}px minmax(${MIN_PX.writing}px, ${round(sizes.writing) * 1000}fr)`,
      rows: `minmax(0, ${round(sizes.notes) * 1000}fr) ${HANDLE_PX}px minmax(0, ${round(1 - sizes.notes) * 1000}fr)`,
    }),
    [sizes, move, done, reset],
  );
}

export function Splitter({
  orientation,
  container,
  position,
  min,
  max,
  onMove,
  onDone,
  onReset,
  label,
}) {
  const [dragging, setDragging] = useState(false);
  const vertical = orientation === "vertical";

  // While dragging, the cursor stays the same over the whole page
  useEffect(() => {
    if (!dragging) return;
    const name = vertical ? "resizingColumns" : "resizingRows";
    document.body.classList.add(name);
    return () => document.body.classList.remove(name);
  }, [dragging, vertical]);

  const positionAt = (event) => {
    const box = container.current?.getBoundingClientRect();
    if (!box) return null;
    const p = vertical
      ? (event.clientX - box.left) / box.width
      : (event.clientY - box.top) / box.height;
    return clamp(p, [min(), max()]);
  };

  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    event.preventDefault(); // no text selection while dragging
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  };
  const onPointerMove = (event) => {
    if (!dragging) return;
    const p = positionAt(event);
    if (p !== null) onMove(p);
  };
  const stop = (event) => {
    if (!dragging) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    setDragging(false);
    onDone();
  };

  const onKeyDown = (event) => {
    const less = vertical ? "ArrowLeft" : "ArrowUp";
    const more = vertical ? "ArrowRight" : "ArrowDown";
    let next = null;
    if (event.key === less) next = position - KEY_STEP;
    else if (event.key === more) next = position + KEY_STEP;
    else if (event.key === "Home") next = min();
    else if (event.key === "End") next = max();
    else if (event.key === "Enter") {
      event.preventDefault();
      onReset();
      return;
    } else return;
    event.preventDefault();
    onMove(clamp(next, [min(), max()]));
    onDone(LOG_AFTER_MS);
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-label={label}
      aria-valuemin={Math.round(min() * 100)}
      aria-valuemax={Math.round(max() * 100)}
      aria-valuenow={Math.round(position * 100)}
      title={`${label}: drag to resize, double-click to reset`}
      className={cx("splitter", orientation, dragging && "dragging")}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onPointerCancel={stop}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    />
  );
}
