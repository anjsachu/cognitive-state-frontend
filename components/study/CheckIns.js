"use client";

// components/study/CheckIns.js
// Short check-ins during the session. Every few minutes a small card asks for the same states
// the camera models estimate, so text, camera and voice share one set of labels:
//   1. how sleepy they are: 1 (extremely alert) to 9 (extremely sleepy, fighting sleep), the
//      Karolinska Sleepiness Scale, with each step worded as in the UTA-RLDD dataset the
//      alertness model learned from (1-3 alert, 6-7 low vigilant, 8-9 drowsy). Pointing at a
//      number, or picking it, shows its words under the scale.
//   2. how engaged, bored, confused and frustrated they feel: very low, low, high or very high
//      (0 to 3), the four states and levels of the engagement model (DAiSEE).
//   3. which emotion they mostly feel: one of the 7 classes of the face and voice models
//      (angry, disgust, fear, happy, sad, surprise, neutral).
// These answers are the labels the models learn from. All names and words come from
// lib/labels.json, the one list shared with the models and the analysis scripts.
//
// Recorded:
//   probe_shown   the card appears          (probeId, page, label = timer | test | after_break)
//   probe_answer  the card closes           (probeId, page, responseMs, sleepiness, engagement,
//                                             boredom, confusion, frustration, emotion,
//                                             label = answered | skipped | timeout | stopped |
//                                             interrupted | session_end)
// interrupted: the participant pressed "End session" while the card was open.
// Sessions recorded before this card have "state" (one feeling) and "effort" (1-9) instead.
//   stuck         a press of "I'm stuck"    (page)
// probe_shown and probe_answer share the same probeId. A probe_shown without an answer
// means the page was reloaded while the card was open.
// "Don't show again" (after a confirmation) stops the check-ins for the rest of the session,
// also after a reload. It is recorded as a probe_answer with label "stopped".
//
// Timing: about every `minutes` (Researcher tools → Settings), 20 % earlier or later at random,
// so participants can't predict it. If the study tab is hidden (another tab or app in front),
// the card waits until they have been back on it for a minute, so the minutes before a card
// show them working on the lecture and not the time they were away. If they are typing, the
// card waits for a 3-second pause (at most 30 seconds), so it doesn't cut a sentence. It never
// moves the keyboard focus away from the notes. The next due time is kept in this browser tab,
// so a reload doesn't restart the clock.
// After a break moment (shown or held back, Lessons.js) the browser event studylog:check-in-after
// ({ ms, label }) moves the next check-in to ms from now; it is recorded with that label
// (after_break), so the analysis can compare the state before and after.

import { useCallback, useEffect, useRef, useState } from "react";
import { useLogger } from "./LoggerProvider.js";
import { withPage } from "../../lib/client/position.js";
import { cx } from "./ui.js";
import labelSpec from "../../lib/labels.json";
import "./checkins.css";

// The testing strip's "Show a check-in" button sends this browser event
export const SHOW_CHECK_IN_NOW = "studylog:show-check-in";
// The next check-in at a set time, with its own label: { ms, label } (see above)
export const CHECK_IN_AFTER = "studylog:check-in-after";

// The sleepiness scale: 1 to 9, each with the words UTA-RLDD used
const SLEEPINESS_WORDS = Object.fromEntries(
  Object.entries(labelSpec.sleepiness.steps).map(([n, words]) => [
    Number(n),
    words,
  ]),
);
const SLEEPINESS_STEPS = Object.keys(SLEEPINESS_WORDS).map(Number);
// The engagement model's four states, in the order the card shows them
const STATES = ["engagement", "boredom", "confusion", "frustration"].map(
  (key) => ({
    key,
    label: labelSpec.states[key].cardWord,
  }),
);
const LEVELS = labelSpec.levels.cardWords; // recorded as 0, 1, 2, 3
// The face and voice models' 7 emotions, as the card shows them
const EMOTIONS = labelSpec.states.emotion.cardOrder.map((value) => ({
  value,
  label: labelSpec.states.emotion.cardWords[value],
}));

const JITTER = 0.2; // 20 % earlier or later at random
const QUIET_MS = 3000; // wait for a typing pause this long…
const MAX_WAIT_MS = 30000; // …but never longer than this
const BACK_FOR_MS = 60000; // after coming back to the tab, wait this long before a card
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

// paused: no new card (e.g. while the end-of-session questions are open); an open card closes
export default function CheckIns({ minutes, paused = false }) {
  const { session, log, registerBeforeEnd } = useLogger();
  const [probe, setProbe] = useState(null); // { probeId } while the card is open
  const [sleepiness, setSleepiness] = useState(null);
  const [peek, setPeek] = useState(null); // the sleepiness step pointed at, to show its words
  const [levels, setLevels] = useState({}); // { engagement: 0-3, boredom: 0-3, ... }
  const [emotion, setEmotion] = useState(null);
  const [confirmStop, setConfirmStop] = useState(false);
  const openRef = useRef(null); // { probeId, shownAt }, readable inside the timers
  const lastKeyAt = useRef(0);
  const backAt = useRef(0); // when the tab last became visible again (0 = never hidden)
  const ended = useRef(false);
  const stopped = useRef(false); // "Don't show again" was confirmed
  const pausedRef = useRef(paused);
  const keepButton = useRef(null);
  const stopButton = useRef(null);
  const askedToStop = useRef(false);
  const nextLabel = useRef(null); // the label of the next card, when it was set (after_break)

  const sessionId = session?.sessionId;

  const show = useCallback(
    (reason) => {
      if (
        openRef.current ||
        ended.current ||
        stopped.current ||
        pausedRef.current
      )
        return;
      const probeId = newProbeId();
      openRef.current = { probeId, shownAt: performance.now() };
      setSleepiness(null);
      setPeek(null);
      setLevels({});
      setEmotion(null);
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
    const onVisibility = () => {
      if (document.visibilityState === "visible") backAt.current = Date.now();
    };
    const onTest = () => show("test");

    const tick = setInterval(() => {
      if (
        openRef.current ||
        ended.current ||
        stopped.current ||
        pausedRef.current
      )
        return;
      const due = readDue(sessionId);
      if (!due) return;
      if (document.visibilityState !== "visible") return; // wait until they are back on this tab…
      const now = Date.now();
      const readyAt = Math.max(due, backAt.current + BACK_FOR_MS); // …and have been back for a minute
      if (now < readyAt) return;
      const typing = now - lastKeyAt.current < QUIET_MS;
      if (typing && now - readyAt < MAX_WAIT_MS) return; // let them finish the sentence
      show(nextLabel.current ?? "timer");
      nextLabel.current = null;
    }, TICK_MS);
    const onAfter = (e) => {
      if (stopped.current || ended.current || !(e.detail?.ms >= 0)) return;
      writeDue(sessionId, Date.now() + e.detail.ms);
      nextLabel.current = e.detail.label ?? null;
    };

    window.addEventListener("keydown", onKey, true);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(SHOW_CHECK_IN_NOW, onTest);
    window.addEventListener(CHECK_IN_AFTER, onAfter);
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
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(SHOW_CHECK_IN_NOW, onTest);
      window.removeEventListener(CHECK_IN_AFTER, onAfter);
      unregisterEnd();
    };
  }, [sessionId, minutes, show, close, registerBeforeEnd]);

  // ----- paused (the participant is ending the session): an open card closes -----
  useEffect(() => {
    pausedRef.current = paused;
    if (paused) close("interrupted");
  }, [paused, close]);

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
  const shownStep = peek ?? sleepiness;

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
        <legend>How sleepy are you right now?</legend>
        <div className="checkInScale">
          {SLEEPINESS_STEPS.map((n) => (
            <label
              key={n}
              className={cx("checkInStep", sleepiness === n && "selected")}
              onMouseEnter={() => setPeek(n)}
              onMouseLeave={() => setPeek(null)}
              onFocus={() => setPeek(n)}
              onBlur={() => setPeek(null)}
            >
              <input
                type="radio"
                name={`sleepiness-${probe.probeId}`}
                value={n}
                checked={sleepiness === n}
                onChange={() => setSleepiness(n)}
                aria-label={`${n}, ${SLEEPINESS_WORDS[n].toLowerCase()}`}
              />
              {n}
            </label>
          ))}
        </div>
        <div className="checkInEnds" aria-hidden="true">
          <span>Extremely alert</span>
          <span>Extremely sleepy</span>
        </div>
        <p
          className={cx("checkInMeaning", shownStep === null && "empty")}
          aria-hidden="true"
        >
          {shownStep === null ? (
            "Point at or pick a number to see what it means."
          ) : (
            <>
              <b>{shownStep}</b> {SLEEPINESS_WORDS[shownStep]}
            </>
          )}
        </p>
      </fieldset>

      <div className="checkInStates">
        <p className="checkInStatesTitle" id={`${titleId}-states`}>
          Right now I feel…
        </p>
        <div className="checkInLevels" aria-hidden="true">
          <span />
          {LEVELS.map((level) => (
            <span key={level}>{level}</span>
          ))}
        </div>
        {STATES.map((state) => (
          <div
            key={state.key}
            className="checkInRow"
            role="radiogroup"
            aria-label={state.label}
          >
            <span className="checkInRowLabel">{state.label}</span>
            {LEVELS.map((level, value) => (
              <label
                key={level}
                className={cx(
                  "checkInStep",
                  levels[state.key] === value && "selected",
                )}
              >
                <input
                  type="radio"
                  name={`${state.key}-${probe.probeId}`}
                  value={value}
                  checked={levels[state.key] === value}
                  onChange={() =>
                    setLevels((now) => ({ ...now, [state.key]: value }))
                  }
                  aria-label={`${state.label}: ${level.toLowerCase()}`}
                />
              </label>
            ))}
          </div>
        ))}
      </div>

      <fieldset>
        <legend>Which feeling fits best right now?</legend>
        <div className="checkInEmotions">
          {EMOTIONS.map((item) => (
            <label
              key={item.value}
              className={cx(
                "checkInChip",
                emotion === item.value && "selected",
              )}
            >
              <input
                type="radio"
                name={`emotion-${probe.probeId}`}
                value={item.value}
                checked={emotion === item.value}
                onChange={() => setEmotion(item.value)}
              />
              {item.label}
            </label>
          ))}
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
            disabled={
              sleepiness === null ||
              STATES.some((state) => levels[state.key] === undefined) ||
              emotion === null
            }
            onClick={() =>
              close("answered", { sleepiness, ...levels, emotion })
            }
          >
            Done
          </button>
        </div>
      )}
    </section>
  );
}

// "I'm stuck" in the top bar: notes the moment (and the PDF page); with micro-lessons on, a
// short lesson about the part on screen follows (components/study/Lessons.js)
export function StuckButton() {
  const { log, session } = useLogger();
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
        title={
          session?.conditions?.lessons
            ? "Press whenever you feel stuck or lost. A short explanation of the part you're reading may appear."
            : "Press whenever you feel stuck or lost. It only notes the moment."
        }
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
