"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useLogger } from "./LoggerProvider.js";
import { useAttention } from "./Attention.js";
import { setCurrentSection } from "../../lib/client/position.js";
import rules from "../../lib/reading.json";

const TICK_MS = 1000;

export const docPos = ({ page, y }) => page - 1 + y;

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
    let candidate = null;
    let furthest = -1;
    const index = new Map(sections.map((s, i) => [s.id, i]));

    const timer = setInterval(() => {
      const shown = view.current;
      if (!shown) return;
      const now = Date.now();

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

export function describeReading({ sections, current, seconds }) {
  if (sections === null) return "no content map";
  if (sections.length === 0) return "no content map for this lecture";
  const i = sections.findIndex((s) => s.id === current);
  if (i < 0) return "not in a section yet";
  const section = sections[i];
  const time = seconds[current] ?? 0;
  return `${i + 1}. ${section.title} (${duration(time)} on screen, ${verdictOf(time, section.words)})`;
}
