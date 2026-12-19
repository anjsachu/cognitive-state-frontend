"use client";

// components/study/Lessons.js
// Micro-lessons (step 3). Notices the moments a short lesson might help, asks the server whether
// to show one (app/api/lessons/route.js; the rules are in lib/lessons.js), and shows it in a card
// at the bottom right: a quick check question, a flashcard, a simpler explanation or a worked
// example about the part of the lecture the learner is on.
//
//   stuck       "I'm stuck" was pressed (always a lesson)
//   wrong_note  the notes check judged a new note wrong or partly correct (NotesCheck.js)
//   confused    the live state says confusion or frustration is high (looked at every 15 s)
//   disengaged  the live state says boredom is high or engagement low (every 15 s), or the
//               learner moved on from a section after less than a third of its reading time
//   test        the testing strip's "Show a lesson" button (always a lesson)
//
// The server decides; at most one decision point every few minutes (Settings), and by chance some
// are held back: no card, but recorded, so shown and held-back moments can be compared later.
// No lesson while the session is paused (the quiz, the last questions), a check-in is open, or
// another lesson is open; and no check-in while a lesson is open (StudyApp.js).
//
// Recorded (lesson events):
//   label "decision"  lessonId, trigger, sectionId, decision (show | hold), probability, itemId, itemKind
//   label "response"  lessonId, itemId, itemKind, sectionId, outcome, responseMs, lessonAnswer
//     outcome: correct | wrong (check question), knew | didnt_know (flashcard),
//     got_it | still_unclear (explanation, example), closed, interrupted, session_end
//
//   <LessonsProvider paused={...} onOpenChange={...}> … </LessonsProvider>   around the workspace
//   const lessons = useLessons();   { on, open, shown, held, nextAt, last }

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLogger } from "./LoggerProvider.js";
import { useLiveState } from "./LiveState.js";
import { expectedSeconds, useReading } from "./Reading.js";
import { useNotesCheck } from "./NotesCheck.js";
import { getCurrentSection } from "../../lib/client/position.js";
import { nowEpochMs } from "../../lib/client/clock.js";
import { notAvailable } from "../../lib/lessons.js";
import { Icon, cx } from "./ui.js";
import "./lessons.css";

export const SHOW_LESSON_NOW = "studylog:show-lesson";
const LOOK_EVERY_MS = 15000; // how often the live state is looked at
const SKIMMED_SHARE = 1 / 3; // moved on after less than this share of a section's reading time
const SKIM_MIN_WORDS = 60; // shorter sections (a heading, a short list) don't count

const EMPTY = {
  on: false,
  open: false,
  shown: 0,
  held: 0,
  nextAt: null,
  last: null,
};
const LessonsContext = createContext(EMPTY);

export function LessonsProvider({ paused = false, onOpenChange, children }) {
  const { session, log, onEvent, registerBeforeEnd } = useLogger();
  const live = useLiveState();
  const reading = useReading();
  const notes = useNotesCheck();
  const [lesson, setLesson] = useState(null); // the open card
  const [stats, setStats] = useState({
    shown: 0,
    held: 0,
    lastT: null,
    last: null,
  });
  const on = session?.conditions?.lessons === true;
  const sessionId = session?.sessionId;

  const busy = useRef(false);
  const lastT = useRef(null); // the last decision point, on the session's clock
  const checkInOpen = useRef(false);
  const noItem = useRef(new Set()); // "trigger:section" with nothing left to show
  const lessonRef = useRef(null);
  const pausedRef = useRef(paused);
  const readingRef = useRef(reading);
  const liveRef = useRef(live);
  lessonRef.current = lesson;
  pausedRef.current = paused;
  readingRef.current = reading;
  liveRef.current = live;

  const sessionT = useCallback(
    () => Math.round(nowEpochMs() - (session?.startEpochMs ?? nowEpochMs())),
    [session],
  );
  const sectionHere = () =>
    getCurrentSection() ?? readingRef.current.sections?.[0]?.id ?? null;
  const titleOf = (sectionId) => {
    const sections = readingRef.current.sections ?? [];
    const i = sections.findIndex((s) => s.id === sectionId);
    return i < 0 ? null : { number: i + 1, title: sections[i].title };
  };

  // ----- a moment: ask the server -----
  const request = useCallback(
    async (trigger, sectionId) => {
      if (!on || !sessionId || !sectionId || busy.current) return;
      if (pausedRef.current || lessonRef.current || checkInOpen.current) return;
      if (noItem.current.has(`${trigger}:${sectionId}`)) return;
      const t = sessionT();
      if (notAvailable(session.conditions, trigger, t, lastT.current)) return;
      busy.current = true;
      try {
        const res = await fetch("/api/lessons", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, trigger, sectionId, t }),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) return;
        if (data.decision !== "show" && data.decision !== "hold") {
          if (data.reason === "no item left")
            noItem.current.add(`${trigger}:${sectionId}`);
          if (data.reason === "too soon") lastT.current = lastT.current ?? t; // e.g. after a page reload
          setStats((s) => ({ ...s, last: data.reason }));
          return;
        }
        lastT.current = t;
        log("lesson", {
          target: "page",
          label: "decision",
          lessonId: data.lessonId,
          trigger,
          sectionId,
          decision: data.decision,
          probability: data.probability,
          itemId: data.item.id,
          itemKind: data.item.kind,
        });
        const shown = data.decision === "show";
        setStats((s) => ({
          shown: s.shown + (shown ? 1 : 0),
          held: s.held + (shown ? 0 : 1),
          lastT: t,
          last: data.decision,
        }));
        if (!shown) return;
        const card = {
          lessonId: data.lessonId,
          item: data.item,
          sectionId,
          ...titleOf(sectionId),
          shownAt: nowEpochMs(),
        };
        if (pausedRef.current || checkInOpen.current) {
          // the session moved on while the server decided: the card never appeared
          log("lesson", {
            target: "page",
            label: "response",
            lessonId: card.lessonId,
            itemId: card.item.id,
            itemKind: card.item.kind,
            sectionId,
            outcome: "interrupted",
            responseMs: 0,
          });
          return;
        }
        setLesson({ ...card, responded: false });
      } catch {
        // offline for a moment: the moment passes
      } finally {
        busy.current = false;
      }
    },
    [on, sessionId, session, log, sessionT],
  );
  const requestRef = useRef(request);
  requestRef.current = request;

  // ----- the learner's answer, and closing the card -----
  const respond = useCallback(
    (outcome, extra = {}) => {
      const open = lessonRef.current;
      if (!open || open.responded) return;
      log("lesson", {
        target: "page",
        label: "response",
        lessonId: open.lessonId,
        itemId: open.item.id,
        itemKind: open.item.kind,
        sectionId: open.sectionId,
        outcome,
        responseMs: Math.round(nowEpochMs() - open.shownAt),
        ...extra,
      });
      lessonRef.current = { ...open, responded: true };
      setLesson(lessonRef.current);
    },
    [log],
  );
  const close = useCallback(
    (outcome = "closed") => {
      respond(outcome);
      lessonRef.current = null;
      setLesson(null);
    },
    [respond],
  );

  useEffect(() => {
    onOpenChange?.(Boolean(lesson));
  }, [lesson, onOpenChange]);

  // the session moved on (the last questions, the quiz): an open card closes
  useEffect(() => {
    if (paused && lessonRef.current) close("interrupted");
  }, [paused, close]);

  useEffect(
    () => registerBeforeEnd(() => lessonRef.current && respond("session_end")),
    [registerBeforeEnd, respond],
  );

  // ----- the moments -----
  // "I'm stuck", check-ins opening and closing, moving on from a section
  useEffect(() => {
    let previous = null;
    return onEvent((event) => {
      if (event.type === "stuck") requestRef.current("stuck", sectionHere());
      else if (event.type === "probe_shown") checkInOpen.current = true;
      else if (event.type === "probe_answer") checkInOpen.current = false;
      else if (event.type === "section") {
        const { sections, seconds } = readingRef.current;
        const index = (id) => (sections ?? []).findIndex((s) => s.id === id);
        const left = (sections ?? [])[index(previous)];
        if (
          left &&
          index(event.sectionId) > index(previous) &&
          left.words >= SKIM_MIN_WORDS
        ) {
          if (
            (seconds[left.id] ?? 0) <
            SKIMMED_SHARE * expectedSeconds(left.words)
          )
            requestRef.current("disengaged", left.id);
        }
        previous = event.sectionId;
      }
    });
  }, [onEvent]);

  // a new wrong or partly correct note (only ones judged after the page opened)
  const openedAt = useRef(Date.now());
  const seenProblems = useRef(new Set());
  useEffect(() => {
    for (const p of notes.problems ?? []) {
      const key = `${p.sectionId}:${p.at}`;
      if (seenProblems.current.has(key) || p.at < openedAt.current) continue;
      seenProblems.current.add(key);
      requestRef.current("wrong_note", p.sectionId);
      break;
    }
  }, [notes.problems]);

  // the live state, every 15 s
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => {
      const state = liveRef.current;
      if (
        state.confusion?.value === "high" ||
        state.frustration?.value === "high"
      )
        requestRef.current("confused", getCurrentSection());
      else if (
        state.boredom?.value === "high" ||
        state.engagement?.value === "low"
      )
        requestRef.current("disengaged", getCurrentSection());
    }, LOOK_EVERY_MS);
    return () => clearInterval(timer);
  }, [on]);

  // the testing strip's button
  useEffect(() => {
    const onTest = () => requestRef.current("test", sectionHere());
    window.addEventListener(SHOW_LESSON_NOW, onTest);
    return () => window.removeEventListener(SHOW_LESSON_NOW, onTest);
  }, []);

  const minutes = session?.conditions?.lessonMinutes ?? 4;
  const value = useMemo(
    () => ({
      on,
      open: Boolean(lesson),
      shown: stats.shown,
      held: stats.held,
      nextAt: stats.lastT === null ? null : stats.lastT + minutes * 60000,
      last: stats.last,
    }),
    [on, lesson, stats, minutes],
  );

  return (
    <LessonsContext.Provider value={value}>
      {children}
      {lesson && (
        <LessonCard lesson={lesson} onRespond={respond} onClose={close} />
      )}
    </LessonsContext.Provider>
  );
}

export function useLessons() {
  return useContext(LessonsContext);
}

// For the testing strip, e.g. "2 shown, 1 held back, next possible in 3 min"
export function describeLessons({ on, open, shown, held, nextAt, last }, t) {
  if (!on) return "off for this session";
  const wait = nextAt === null ? 0 : Math.ceil((nextAt - t) / 60000);
  const next = wait > 0 ? `, next possible in ${wait} min` : "";
  const note =
    last && !["show", "hold"].includes(last) ? ` (last moment: ${last})` : "";
  return `${shown} shown, ${held} held back${open ? ", one open" : ""}${next}${note}`;
}

// ---------------------------------------------------------------- the card

const HEADINGS = {
  question: "Quick check",
  flashcard: "Flashcard",
  explanation: "In simpler words",
  example: "A worked example",
};

// The options of a check question in an order of their own (the same for the same lesson)
function shuffled(count, seed) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++)
    h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0;
  const order = [...Array(count).keys()];
  for (let i = count - 1; i > 0; i--) {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    const j = h % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function LessonCard({ lesson, onRespond, onClose }) {
  const { item } = lesson;
  const [picked, setPicked] = useState(null); // check question: the option chosen (as written)
  const [flipped, setFlipped] = useState(false);
  const order = useMemo(
    () =>
      item.kind === "question"
        ? shuffled(item.options.length, lesson.lessonId)
        : [],
    [item, lesson.lessonId],
  );
  const headingId = `lesson-${lesson.lessonId}`;

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose("closed");
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <section
      className="lessonCard"
      role="dialog"
      aria-modal="false"
      aria-labelledby={headingId}
    >
      <div className="lessonHead">
        <div>
          <h2 id={headingId}>{HEADINGS[item.kind]}</h2>
          {lesson.title && (
            <p className="lessonAbout">
              About {lesson.number}. {lesson.title}
            </p>
          )}
        </div>
        <button
          type="button"
          className="lessonClose"
          aria-label="Close"
          onClick={() => onClose("closed")}
        >
          <Icon name="x" size={16} />
        </button>
      </div>

      {item.kind === "question" && (
        <>
          <p className="lessonText">{item.question}</p>
          <div className="lessonOptions" role="group" aria-label="Answers">
            {order.map((i) => {
              const chosen = picked === i;
              const right = picked !== null && i === item.answer;
              return (
                <button
                  key={i}
                  type="button"
                  className={cx(
                    "lessonOption",
                    chosen && "chosen",
                    right && "right",
                    chosen && !right && "wrong",
                  )}
                  disabled={picked !== null}
                  aria-pressed={chosen}
                  onClick={() => {
                    setPicked(i);
                    onRespond(i === item.answer ? "correct" : "wrong", {
                      lessonAnswer: i,
                    });
                  }}
                >
                  {item.options[i]}
                </button>
              );
            })}
          </div>
          {picked !== null && (
            <p
              className={cx(
                "lessonFeedback",
                picked === item.answer ? "good" : "bad",
              )}
              role="status"
            >
              {picked === item.answer
                ? "Right."
                : `Not quite. The right answer is: ${item.options[item.answer]}`}
            </p>
          )}
          {picked !== null && (
            <div className="lessonActions">
              <button
                type="button"
                className="button primary small"
                onClick={() => onClose()}
              >
                Continue
              </button>
            </div>
          )}
        </>
      )}

      {item.kind === "flashcard" && (
        <>
          <p className="lessonFront">{item.front}</p>
          {flipped ? (
            <>
              <p className="lessonText lessonBack">{item.back}</p>
              <div className="lessonActions">
                <button
                  type="button"
                  className="button primary small"
                  onClick={() => (onRespond("knew"), onClose())}
                >
                  I knew it
                </button>
                <button
                  type="button"
                  className="button secondary small"
                  onClick={() => (onRespond("didnt_know"), onClose())}
                >
                  I didn&apos;t know it
                </button>
              </div>
            </>
          ) : (
            <div className="lessonActions">
              <button
                type="button"
                className="button secondary small"
                onClick={() => setFlipped(true)}
              >
                Show the answer
              </button>
            </div>
          )}
        </>
      )}

      {(item.kind === "explanation" || item.kind === "example") && (
        <>
          <p className="lessonText">{item.text}</p>
          <div className="lessonActions">
            <button
              type="button"
              className="button primary small"
              onClick={() => (onRespond("got_it"), onClose())}
            >
              Got it
            </button>
            <button
              type="button"
              className="button secondary small"
              onClick={() => (onRespond("still_unclear"), onClose())}
            >
              Still unclear
            </button>
          </div>
        </>
      )}
    </section>
  );
}
