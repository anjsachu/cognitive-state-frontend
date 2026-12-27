"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLogger } from "./LoggerProvider.js";
import { withPage } from "../../lib/client/position.js";

export const INACTIVE_AFTER_MS = 90000;
export const AWAY_AFTER_MS = 10000;
const MIN_MOUSE_PX = 20;
const TICK_MS = 1000;

const ACTIVITY_TYPES = new Set([
  "keydown",
  "edit",
  "paste",
  "copy",
  "cut",
  "selection",
  "scroll",
  "pdf_page",
  "pdf_zoom",
  "ai_question",
  "stuck",
  "probe_answer",
]);

function isActivity(event) {
  if (event.type === "mouse")
    return event.mouseDist >= MIN_MOUSE_PX || event.clicks > 0;
  return ACTIVITY_TYPES.has(event.type);
}

function onThePage() {
  return document.visibilityState === "visible" && document.hasFocus();
}

const AttentionContext = createContext(null);

export function AttentionProvider({ children }) {
  const { session, log, onEvent } = useLogger();
  const [current, setCurrent] = useState({ state: null, since: 0 });
  const lastActivityAt = useRef(0);
  const sessionId = session?.sessionId;

  useEffect(() => {
    if (!sessionId) return;
    let state = null;
    let leftAt = null;
    lastActivityAt.current = Date.now();

    const change = (next) => {
      if (next === state) return;
      state = next;
      setCurrent({ state: next, since: Date.now() });
      log("attention", withPage({ target: "page", label: next }));
    };

    const stopListening = onEvent((event) => {
      if (isActivity(event)) lastActivityAt.current = Date.now();
    });

    const onLeave = () => {
      leftAt ??= Date.now();
    };
    const onVisibility = () => {
      if (document.visibilityState !== "visible") onLeave();
    };

    const tick = () => {
      const now = Date.now();
      if (!onThePage()) {
        leftAt ??= now;
        if (now - leftAt >= AWAY_AFTER_MS) change("away");
        return;
      }
      if (leftAt !== null) {
        if (state === "away") lastActivityAt.current = now;
        leftAt = null;
      }
      change(
        now - lastActivityAt.current >= INACTIVE_AFTER_MS
          ? "inactive"
          : "active",
      );
    };

    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, TICK_MS);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onLeave);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onLeave);
      stopListening();
    };
  }, [sessionId, log, onEvent]);

  const value = useMemo(
    () => ({ ...current, getLastActivityAt: () => lastActivityAt.current }),
    [current],
  );
  return (
    <AttentionContext.Provider value={value}>
      {children}
    </AttentionContext.Provider>
  );
}

export function useAttention() {
  return (
    useContext(AttentionContext) ?? {
      state: null,
      since: 0,
      getLastActivityAt: () => 0,
    }
  );
}

function duration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

export function describeAttention({ state, since, getLastActivityAt }) {
  const now = Date.now();
  if (state === "active") return "active";
  if (state === "inactive")
    return `inactive (nothing done for ${duration(now - getLastActivityAt())})`;
  if (state === "away")
    return `away (for ${duration(now - since + AWAY_AFTER_MS)})`;
  return "…";
}
