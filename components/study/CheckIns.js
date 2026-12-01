"use client";

// components/study/CheckIns.js
// Short check-ins during the session. Every few minutes a small card asks:
//   1. how the participant feels right now: focused, confused, frustrated, bored or neutral
//   2. how much mental effort they are putting in: 1 (very, very low) to 9 (very, very high)
// These answers are the labels the models learn from.
//
// Recorded:
//   probe_shown   the card appears          (probeId, page, label = timer | test)
//   probe_answer  the card closes           (probeId, page, responseMs, state, effort,
//                                             label = answered | skipped | timeout | stopped | session_end)
//   stuck         a press of "I'm stuck"    (page)
// probe_shown and probe_answer share the same probeId. A probe_shown without an answer
// means the page was reloaded while the card was open.
// "Don't show again" (after a confirmation) stops the check-ins for the rest of the session,
// also after a reload. It is recorded as a probe_answer with label "stopped".
//
// Timing: about every `minutes` (Researcher tools → Settings), 20 % earlier or later at random,
// so participants can't predict it. If they are typing, the card waits for a 3-second pause
// (at most 30 seconds), so it doesn't cut a sentence. It never moves the keyboard focus
// away from the notes. The next due time is kept in this browser tab, so a reload doesn't
// restart the clock.

import { useCallback, useEffect, useRef, useState } from "react";
import { useLogger } from "./LoggerProvider.js";
import { withPage } from "../../lib/client/position.js";
import { cx } from "./ui.js";
import "./checkins.css";

// The testing strip's "Show a check-in" button sends this browser event
export const SHOW_CHECK_IN_NOW = "studylog:show-check-in";

const FEELINGS = [
  { value: "focused", label: "Focused" },
  { value: "confused", label: "Confused" },
  { value: "frustrated", label: "Frustrated" },
  { value: "bored", label: "Bored" },
  { value: "neutral", label: "Neutral" },
];
const EFFORT_STEPS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

const JITTER = 0.2; // 20 % earlier or later at random
const QUIET_MS = 3000; // wait for a typing pause this long…
const MAX_WAIT_MS = 30000; // …but never longer than this
const OPEN_FOR_MS = 60000; // a card nobody answers closes itself after a minute
const TICK_MS = 1000;
const dueKey = (sessionId) => `studylog:checkin:${sessionId}`;
const stoppedKey = (sessionId) => `studylog:checkin-stopped:${sessionId}`;

function newProbeId() {
  return (
    globalThis.crypto?.randomUUID?.().slice(0, 8) ??
    Math.random().toString(36).slice(2, 10)
  );
}

// When the next check-in is due, as Date.now() milliseconds
function nextDue(minutes) {
  const ms = minutes * 60000 * (1 - JITTER + Math.random() * 2 * JITTER);
  return Date.now() + Math.round(ms);
}

function readDue(sessionId) {
  try {
    const value = Number(sessionStorage.getItem(dueKey(sessionId)));
    return value > 0 ? value : null;
  } catch {
    return null;
  }
}

function readStopped(sessionId) {
  try {
    return sessionStorage.getItem(stoppedKey(sessionId)) === "1";
  } catch {
    return false;
  }
}

function writeDue(sessionId, epochMs) {
  try {
    sessionStorage.setItem(dueKey(sessionId), String(epochMs));
  } catch {
    // storage blocked: the check-in still comes, the clock just restarts after a reload
  }
}

export default function CheckIns({ minutes }) {
  const { session, log, registerBeforeEnd } = useLogger();
  const [probe, setProbe] = useState(null); // { probeId } while the card is open
  const [feeling, setFeeling] = useState(null);
  const [effort, setEffort] = useState(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const openRef = useRef(null); // { probeId, shownAt }, readable inside the timers
  const lastKeyAt = useRef(0);
  const ended = useRef(false);
  const stopped = useRef(false); // "Don't show again" was confirmed
  const keepButton = useRef(null);
  const stopButton = useRef(null);
  const askedToStop = useRef(false);

  const sessionId = session?.sessionId;

  const show = useCallback(
    (reason) => {
      if (openRef.current || ended.current || stopped.current) return;
      const probeId = newProbeId();
      openRef.current = { probeId, shownAt: performance.now() };
      setFeeling(null);
      setEffort(null);
      setConfirmStop(false);
      askedToStop.current = false;
      setProbe({ probeId });
      log("probe_shown", withPage({ target: "page", probeId, label: reason }));
    },
    [log],
  );

  const close = useCallback(
    (label, answer = {}) => {
      const open = openRef.current;
      if (!open) return;
      openRef.current = null;
      log(
        "probe_answer",
        withPage({
          target: "page",
          probeId: open.probeId,
          label,
          responseMs: Math.round(performance.now() - open.shownAt),
          ...answer,
        }),
      );
      setProbe(null);
      if (!ended.current && !stopped.current)
        writeDue(sessionId, nextDue(minutes));
    },
    [log, sessionId, minutes],
  );

  // "Don't show again", after the participant confirmed it
  const stop = useCallback(() => {
    stopped.current = true;
    try {
      sessionStorage.setItem(stoppedKey(sessionId), "1");
    } catch {
      // storage blocked: they stop for now, but would come back after a reload
    }
    close("stopped");
  }, [sessionId, close]);

  // ----- the clock -----
  useEffect(() => {
    if (!sessionId) return;
    ended.current = false;
    stopped.current = readStopped(sessionId);
    if (!readDue(sessionId)) writeDue(sessionId, nextDue(minutes));

    const onKey = () => {
      lastKeyAt.current = Date.now();
    };
    const onTest = () => show("test");

    const tick = setInterval(() => {
      if (openRef.current || ended.current || stopped.current) return;
      const due = readDue(sessionId);
      const now = Date.now();
      if (!due || now < due) return;
      if (document.visibilityState !== "visible") return; // wait until they are back on this tab
      const typing = now - lastKeyAt.current < QUIET_MS;
      if (typing && now - due < MAX_WAIT_MS) return; // let them finish the sentence
      show("timer");
    }, TICK_MS);

    window.addEventListener("keydown", onKey, true);
    window.addEventListener(SHOW_CHECK_IN_NOW, onTest);
    const unregisterEnd = registerBeforeEnd(() => {
      ended.current = true;
      close("session_end");
      try {
        sessionStorage.removeItem(dueKey(sessionId));
        sessionStorage.removeItem(stoppedKey(sessionId));
      } catch {
        // nothing to remove
      }
    });

    return () => {
      clearInterval(tick);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener(SHOW_CHECK_IN_NOW, onTest);
      unregisterEnd();
    };
  }, [sessionId, minutes, show, close, registerBeforeEnd]);

  // ----- "Don't show again" asks first: the keyboard moves to "Keep them" and back -----
  useEffect(() => {
    if (confirmStop) {
      askedToStop.current = true;
      keepButton.current?.focus();
    } else if (askedToStop.current) {
      askedToStop.current = false;
      stopButton.current?.focus();
    }
  }, [confirmStop]);

  // ----- a card nobody answers closes itself -----
  useEffect(() => {
    if (!probe) return;
    const timer = setTimeout(() => close("timeout"), OPEN_FOR_MS);
    return () => clearTimeout(timer);
  }, [probe, close]);

  if (!probe) return null;

  const titleId = `check-in-${probe.probeId}`;

  return (
    <section
      className="checkIn"
      role="region"
      aria-labelledby={titleId}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        if (confirmStop) setConfirmStop(false);
        else close("skipped");
      }}
    >
      <div className="checkInHead">
        <h2 id={titleId}>Quick check-in</h2>
        <button
          type="button"
          className="checkInSkip"
          onClick={() => close("skipped")}
        >
          Skip
        </button>
      </div>

      <fieldset>
        <legend>Right now I feel…</legend>
        <div className="checkInFeelings">
          {FEELINGS.map((f) => (
            <label
              key={f.value}
              className={cx("checkInChip", feeling === f.value && "selected")}
            >
              <input
                type="radio"
                name={`feeling-${probe.probeId}`}
                value={f.value}
                checked={feeling === f.value}
                onChange={() => setFeeling(f.value)}
              />
              {f.label}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend>How much mental effort are you putting in right now?</legend>
        <div className="checkInScale">
          {EFFORT_STEPS.map((n) => (
            <label
              key={n}
              className={cx("checkInStep", effort === n && "selected")}
            >
              <input
                type="radio"
                name={`effort-${probe.probeId}`}
                value={n}
                checked={effort === n}
                onChange={() => setEffort(n)}
                aria-label={
                  n === 1
                    ? "1, very, very low"
                    : n === 9
                      ? "9, very, very high"
                      : String(n)
                }
              />
              {n}
            </label>
          ))}
        </div>
        <div className="checkInEnds" aria-hidden="true">
          <span>Very, very low</span>
          <span>Very, very high</span>
        </div>
      </fieldset>

      {confirmStop ? (
        <div
          className="checkInConfirm"
          role="group"
          aria-label="Stop the check-ins?"
        >
          <p>Stop the check-ins for the rest of this session?</p>
          <div>
            <button
              type="button"
              className="button secondary small"
              onClick={stop}
            >
              Yes, stop
            </button>
            <button
              type="button"
              className="button ghost small"
              ref={keepButton}
              onClick={() => setConfirmStop(false)}
            >
              Keep them
            </button>
          </div>
        </div>
      ) : (
        <div className="checkInActions">
          <button
            type="button"
            className="checkInStop"
            ref={stopButton}
            onClick={() => setConfirmStop(true)}
          >
            Don&apos;t show again
          </button>
          <button
            type="button"
            className="button primary small"
            disabled={feeling === null || effort === null}
            onClick={() => close("answered", { state: feeling, effort })}
          >
            Done
          </button>
        </div>
      )}
    </section>
  );
}

// "I'm stuck" in the top bar: notes the moment (and the PDF page), nothing else happens
export function StuckButton() {
  const { log } = useLogger();
  const [noted, setNoted] = useState(false);

  useEffect(() => {
    if (!noted) return;
    const timer = setTimeout(() => setNoted(false), 2500);
    return () => clearTimeout(timer);
  }, [noted]);

  return (
    <>
      <button
        type="button"
        className={cx("pill", "stuckButton", noted && "on")}
        title="Press whenever you feel stuck or lost. It only notes the moment."
        onClick={() => {
          log("stuck", withPage({ target: "page", label: "button" }));
          setNoted(true);
        }}
      >
        {noted ? "Noted, thanks" : "I'm stuck"}
      </button>
      <span className="srOnly" role="status">
        {noted ? "Noted" : ""}
      </span>
    </>
  );
}
