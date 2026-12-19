"use client";

// components/study/Reading.js
// Which part of the lecture the learner is reading, live, by section of the content map
// (lib/contentMap.js), from what the PDF viewer reports to be on screen (view events):
//
//   current section   the section in the middle of the screen, once it has stayed there for
//                     minStaySeconds (so sections that only flash by while scrolling don't count)
//   time per section  each second the learner is on the lecture counts for the sections on screen,
//                     split by how much of the screen each one fills. Only while the study tab is
//                     visible and in front, the attention estimate is "active" (Attention.js), and
//                     the lecture isn't covered (paused: the questions and the quiz at the end)
//   read / skimmed    on screen for at least readShare of the time it takes to read at
//                     wordsPerMinute: read; less: skimmed; under minSeenSeconds: not seen
//   came back         the current section became one that had been left before, further up
//
// The rules are in lib/reading.json, which reading.py and features.py read too, so the analysis
// works the time out the same way (from the view events and the exported section map).
// Recorded: a "section" event whenever the current section changes (sectionId, returned).
// The current section is also added to questions, check-ins and notes snapshots (withPage).
// Participants see nothing of this; the testing strip shows it.
//
//   <ReadingProvider paused={...}> … </ReadingProvider>   inside <AttentionProvider>
//   const reading = useReading();
//     { sections, current, onCurrent, seconds: { s1: 12, ... }, returns: { s2: 1 } }

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useLogger } from "./LoggerProvider.js";
import { useAttention } from "./Attention.js";
import { setCurrentSection } from "../../lib/client/position.js";
import rules from "../../lib/reading.json";

const TICK_MS = 1000;

// A position in the lecture as one number: page 3 at 40 % → 2.4
export const docPos = ({ page, y }) => page - 1 + y;

// How much of the screen each section fills: { s2: 0.7, s3: 0.3 }
export function sharesOf(sections, view) {
  const top = docPos(view.from);
  const bottom = docPos(view.to);
  const span = bottom - top;
  const shares = {};
  if (!(span > 0)) return shares;
  for (const section of sections) {
    const overlap =
      Math.min(bottom, docPos(section.end)) -
      Math.max(top, docPos(section.start));
    if (overlap > 0) shares[section.id] = overlap / span;
  }
  return shares;
}

// The section at a position (the last one past its end)
export function sectionAt(sections, position) {
  let found = sections[0] ?? null;
  for (const section of sections) {
    if (docPos(section.start) <= position) found = section;
  }
  return found;
}

export const expectedSeconds = (words) => (words / rules.wordsPerMinute) * 60;

export function verdictOf(seconds, words) {
  if (seconds < rules.minSeenSeconds) return "not seen";
  return seconds >= rules.readShare * expectedSeconds(words)
    ? "read"
    : "skimmed";
}

const EMPTY = {
  sections: null,
  current: null,
  onCurrent: 0,
  seconds: {},
  returns: {},
};
const ReadingContext = createContext(EMPTY);

export function ReadingProvider({ paused = false, children }) {
  const { session, log, onEvent } = useLogger();
  const { state: attention } = useAttention();
  const [sections, setSections] = useState(null);
  const [reading, setReading] = useState(EMPTY);
  const view = useRef(null);
  const pausedRef = useRef(paused);
  const attentionRef = useRef(attention);
  pausedRef.current = paused;
  attentionRef.current = attention;
  const sessionId = session?.sessionId;

  // The session's sections (only where they are, not their items)
  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    fetch(`/api/map?sessionId=${encodeURIComponent(sessionId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => !cancelled && setSections(data?.sections ?? []))
      .catch(() => !cancelled && setSections([]));
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  // What the PDF viewer says is on screen
  useEffect(
    () =>
      onEvent((event) => {
        if (event.type !== "view") return;
        view.current = {
          from: { page: event.fromPage, y: event.fromY },
          to: { page: event.toPage, y: event.toY },
        };
      }),
    [onEvent],
  );

  useEffect(() => {
    if (!sections?.length) return;
    const seconds = {};
    const returns = {};
    const visited = new Set();
    let current = null;
    let onCurrent = 0;
    let candidate = null; // { id, since }
    let furthest = -1;
    const index = new Map(sections.map((s, i) => [s.id, i]));

    const timer = setInterval(() => {
      const shown = view.current;
      if (!shown) return;
      const now = Date.now();

      // the current section: the middle of the screen, once it stays there
      if (!pausedRef.current) {
        const middle = sectionAt(
          sections,
          (docPos(shown.from) + docPos(shown.to)) / 2,
        );
        if (middle && middle.id !== candidate?.id)
          candidate = { id: middle.id, since: now };
        if (
          candidate &&
          candidate.id !== current &&
          now - candidate.since >= rules.minStaySeconds * 1000
        ) {
          const returned =
            visited.has(candidate.id) && index.get(candidate.id) < furthest;
          if (returned)
            returns[candidate.id] = (returns[candidate.id] ?? 0) + 1;
          current = candidate.id;
          onCurrent = 0;
          visited.add(current);
          furthest = Math.max(furthest, index.get(current));
          setCurrentSection(current);
          log("section", { target: "pdf", sectionId: current, returned });
        }
      }

      // the time: only while the learner is on the lecture
      const onPage =
        document.visibilityState === "visible" && document.hasFocus();
      if (!pausedRef.current && onPage && attentionRef.current === "active") {
        const shares = sharesOf(sections, shown);
        for (const [id, share] of Object.entries(shares))
          seconds[id] = (seconds[id] ?? 0) + share * (TICK_MS / 1000);
        if (current) onCurrent += (shares[current] ?? 0) * (TICK_MS / 1000);
      }
      setReading({
        sections,
        current,
        onCurrent,
        seconds: { ...seconds },
        returns: { ...returns },
      });
    }, TICK_MS);

    return () => {
      clearInterval(timer);
      setCurrentSection(null);
    };
  }, [sections, log]);

  return (
    <ReadingContext.Provider value={reading}>
      {children}
    </ReadingContext.Provider>
  );
}

export function useReading() {
  return useContext(ReadingContext);
}

const duration = (s) =>
  s < 60
    ? `${Math.round(s)} s`
    : `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;

// For the testing strip, e.g. "2. Summary (1 min 20 s on screen, read)"
export function describeReading({ sections, current, seconds }) {
  if (sections === null) return "no content map";
  if (sections.length === 0) return "no content map for this lecture";
  const i = sections.findIndex((s) => s.id === current);
  if (i < 0) return "not in a section yet";
  const section = sections[i];
  const time = seconds[current] ?? 0;
  return `${i + 1}. ${section.title} (${duration(time)} on screen, ${verdictOf(time, section.words)})`;
}
