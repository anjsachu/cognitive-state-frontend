"use client";

// components/study/LiveState.js
// The learner's state right now, in the shared states and classes of lib/labels.json
// (alertness, engagement, boredom, confusion, frustration, emotion), from whichever sources
// have something to say:
//
//   fusion   the NEURA backend's combination of camera and voice
//   camera   the camera models
//   voice    the voice model
//   text     the AI's labels of the learner's questions (AiChat.js)
//
// For each state the first source in SOURCE_ORDER with a fresh estimate wins: with camera and
// voice on, their fusion (as the backend already does); with only the camera, the camera; with
// only the microphone, the voice; with neither, the text. Every state the chosen source can't
// estimate falls through to the next, e.g. confusion from text while voice gives the emotion.
// An estimate counts as fresh for FRESH_FOR_MS: camera and voice predict all the time, a question
// label holds until the next question, but at most 5 minutes. Without any: unknown.
//
// Recorded: a model_state event with source "live" whenever a state's value or source changes
// (label = the class or "unknown", basis = the source it came from, confidence as given).
// Participants see nothing of this; the testing strip shows it.
//
// A second, text-only view (the same rules with the text as the only source) is kept for the
// micro-lessons: with the setting "lesson triggers from: text only" (conditions.lessonSource
// "text"), they look at that view, so the camera's estimates are recorded but trigger nothing.
// The text-only view is not recorded separately: its estimates are the text's own model_state events.
//
//   <LiveStateProvider> … </LiveStateProvider>   around the workspace
//   const live = useLiveState();   { engagement: { value, source, at, confidence } | null, ... }
//   const forLessons = useLessonState(conditions);   the view the lessons use

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useLogger } from "./LoggerProvider.js";
import labelSpec from "../../lib/labels.json";
import { triggersFrom } from "../../lib/lessons.js";

export const SOURCE_ORDER = ["fusion", "camera", "voice", "text"];
export const FRESH_FOR_MS = {
  fusion: 15000,
  camera: 15000,
  voice: 15000,
  text: 5 * 60000,
};
const MODELS = Object.keys(labelSpec.states);
const TICK_MS = 1000;

// A predicted class on the camera models' scales (DAiSEE's four levels merged into three)
export function mergedClass(model, label) {
  const spec = labelSpec.states[model];
  if (!spec || typeof label !== "string") return null;
  if (spec.fromLevel && label in spec.fromLevel) return spec.fromLevel[label];
  return spec.classes.includes(label) ? label : null;
}

export const TEXT_ONLY = ["text"];

// From the newest estimate of every source and model: the state now
export function decideState(latest, now, sources = SOURCE_ORDER) {
  const state = {};
  for (const model of MODELS) {
    state[model] = null;
    for (const source of sources) {
      const estimate = latest.get(`${source}:${model}`);
      if (estimate && now - estimate.at <= FRESH_FOR_MS[source]) {
        state[model] = { ...estimate, source };
        break;
      }
    }
  }
  return state;
}

const key = (estimate) =>
  estimate ? `${estimate.value}|${estimate.source}` : "unknown";

const LiveStateContext = createContext(null);

const EMPTY_VIEWS = {
  all: decideState(new Map(), 0),
  text: decideState(new Map(), 0, TEXT_ONLY),
};

export function LiveStateProvider({ children }) {
  const { session, log, onEvent } = useLogger();
  const [views, setViews] = useState(EMPTY_VIEWS);
  const latest = useRef(new Map()); // "camera:emotion" → { value, confidence, at }
  const sessionId = session?.sessionId;

  useEffect(() => {
    if (!sessionId) return;
    latest.current = new Map();
    let shown = decideState(latest.current, Date.now()); // what was decided (and recorded) last
    let shownText = decideState(latest.current, Date.now(), TEXT_ONLY);

    const decide = () => {
      const now = Date.now();
      const next = decideState(latest.current, now);
      const nextText = decideState(latest.current, now, TEXT_ONLY);
      const changed = MODELS.filter(
        (model) => key(next[model]) !== key(shown[model]),
      );
      const textChanged = MODELS.some(
        (model) => key(nextText[model]) !== key(shownText[model]),
      );
      if (changed.length === 0 && !textChanged) return;
      for (const model of changed) {
        const estimate = next[model];
        log("model_state", {
          target: "page",
          source: "live",
          model,
          label: estimate?.value ?? "unknown",
          basis: estimate?.source ?? "none",
          ...(typeof estimate?.confidence === "number"
            ? { confidence: estimate.confidence }
            : {}),
        });
      }
      if (changed.length > 0) shown = next;
      if (textChanged) shownText = nextText;
      setViews({ all: shown, text: shownText });
    };

    const stopListening = onEvent((event) => {
      if (event.type !== "model_state" || !SOURCE_ORDER.includes(event.source))
        return;
      const value = mergedClass(event.model, event.label);
      if (!value) return;
      latest.current.set(`${event.source}:${event.model}`, {
        value,
        confidence:
          typeof event.confidence === "number" ? event.confidence : null,
        at: Date.now(),
      });
      queueMicrotask(decide); // after the event that brought it is fully logged
    });
    const timer = setInterval(decide, TICK_MS); // estimates going stale

    return () => {
      stopListening();
      clearInterval(timer);
      setViews(EMPTY_VIEWS);
    };
  }, [sessionId, log, onEvent]);

  return (
    <LiveStateContext.Provider value={views}>
      {children}
    </LiveStateContext.Provider>
  );
}

/** The live state from all sources (what is recorded and shown in the testing strip). */
export function useLiveState() {
  return (useContext(LiveStateContext) ?? EMPTY_VIEWS).all;
}

/** The view the micro-lessons use: text only, or all sources (see triggersFrom in lib/lessons.js). */
export function useLessonState(conditions) {
  const views = useContext(LiveStateContext) ?? EMPTY_VIEWS;
  return triggersFrom(conditions) === "text" ? views.text : views.all;
}

const NAMES = { alertness: "alertness", emotion: "feeling" };

// For the testing strip, e.g. "confused high, frustrated low, feeling neutral (text, 12 s ago)"
export function describeLiveState(state, now = Date.now()) {
  const known = MODELS.filter((model) => state[model]);
  if (known.length === 0)
    return "unknown (nothing from text, camera or voice yet)";
  const name = (model) =>
    NAMES[model] ?? labelSpec.states[model].cardWord?.toLowerCase() ?? model;
  const value = (model) => state[model].value.replace(/_/g, " "); // very_high → very high
  const ago = (at) => `${Math.max(0, Math.round((now - at) / 1000))} s ago`;
  const sources = new Set(known.map((model) => state[model].source));
  if (sources.size === 1) {
    const newest = Math.max(...known.map((model) => state[model].at));
    return `${known.map((model) => `${name(model)} ${value(model)}`).join(", ")} (${[...sources][0]}, ${ago(newest)})`;
  }
  return known
    .map((model) => `${name(model)} ${value(model)} (${state[model].source})`)
    .join(", ");
}
