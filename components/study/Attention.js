"use client";

// components/study/Attention.js
// A live estimate of whether the learner is working on the lecture right now.
// Simple rules for now; a model trained on the study data can replace them later.
//
//   active    on the study page and did something in the last 90 seconds: typed, scrolled,
//             moved the mouse, changed or zoomed the PDF page, selected text, asked the AI, ...
//   inactive  on the study page, but nothing for 90 seconds. This can be careful reading of
//             one page or attention elsewhere: comparing it with the check-in answers shows which.
//   away      another tab or app has been in front for at least 10 seconds
//             (shorter switches don't count). Coming back counts as activity.
//
// Recorded: an "attention" event (label = active | inactive | away) whenever the estimate
// changes, and once when the session starts or the page is reloaded. "inactive" is therefore
// logged 90 seconds after the last activity, "away" 10 seconds after leaving.
// Participants see nothing of this; the testing strip shows it.
//
//   <AttentionProvider> … </AttentionProvider>   around the workspace
//   const { state, since, getLastActivityAt } = useAttention();
//     state: "active" | "inactive" | "away" | null (not known yet)
//     since: when the current state began (Date.now() milliseconds)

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

export const INACTIVE_AFTER_MS = 90000; // nothing done for this long → inactive
export const AWAY_AFTER_MS = 10000; // another tab or app in front this long → away
const MIN_MOUSE_PX = 20; // smaller mouse movements (e.g. a bumped desk) don't count
const TICK_MS = 1000;

// Events that show the learner is doing something on the page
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

// The study tab is in front and the browser window is the active one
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
    let leftAt = null; // when they left the page, while they are gone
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

    // The exact moment they leave (the next tick checks whether they really left)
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
        if (state === "away") lastActivityAt.current = now; // coming back counts as activity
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

// "45 s" or "2 min 5 s"
function duration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

// For the testing strip, e.g. "inactive (nothing done for 1 min 40 s)"
export function describeAttention({ state, since, getLastActivityAt }) {
  const now = Date.now();
  if (state === "active") return "active";
  if (state === "inactive")
    return `inactive (nothing done for ${duration(now - getLastActivityAt())})`;
  if (state === "away")
    return `away (for ${duration(now - since + AWAY_AFTER_MS)})`;
  return "…";
}
