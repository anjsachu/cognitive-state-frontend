"use client";

// components/study/Lessons.js
// Micro-lessons and the adaptive break. Notices the moments a short lesson or a break might help,
// asks the server whether to show one (app/api/lessons/route.js; the rules and the lesson kinds are
// in lib/lessons.js), and shows it in a card at the bottom right.
//
//   stuck       "I'm stuck" was pressed (always a lesson)
//   wrong_note  the notes check judged a new note wrong or partly correct (NotesCheck.js)
//   confused    the live state says confusion or frustration is high (looked at every 15 s)
//   disengaged  the live state says boredom is high or engagement low (every 15 s), or the
//               learner moved on from a section after less than a third of its reading time
//   milestone   the learner moved on from a section they had read (Reading.js: "read"), or
//               milestoneMinutes went by without a decision point while they were active (the timer).
//               It shows "missing from your notes", a recap quiz, or one item (see lib/lessons.js).
//   break       (breaks on) back after INACTIVE_FOR_BREAK_MS of "inactive" (no input for 90 s and
//               more) while the tab stayed in front, the camera's alertness low vigilant or drowsy
//               (only with "camera when on"), or breakMinutes went by (the break timer)
//   test, break_test   the testing strip's "Show a lesson" and "Show a break" buttons (always shown)
//
// Where confused, disengaged and the camera's tiredness come from depends on the session's setting
// "lesson triggers from" (conditions.lessonSource, see LiveState.js). Every decision records what
// noticed the moment (triggerSource): button (I'm stuck), notes (the notes check), reading (moved on
// quickly, or after reading a section), timer (the milestone or break timer), inactivity, text or
// camera (the live state's source for the state that fired), test.
//
// The server decides; lesson moments at most one every few minutes (Settings), breaks at most one
// every 15 minutes, and by chance some are held back: no card, but recorded, so shown and held-back
// moments can be compared later. About 2 minutes after every break moment, shown (after the break)
// or held back, a check-in comes (label after_break, CheckIns.js), for the before and after.
// No lesson while the session is paused (the quiz, the last questions), a check-in is open, or
// another lesson is open; and no check-in while a lesson is open (StudyApp.js). During a break the
// lecture is covered and its reading time stops (onBreakChange, StudyApp.js).
//
// Recorded (lesson events):
//   label "decision"  lessonId, trigger, triggerSource, sectionId, decision (show | hold), probability,
//                     itemId, itemKind, itemIds (a recap's questions)
//   label "response"  lessonId, itemId, itemKind, sectionId, outcome, responseMs, and by kind:
//     question     outcome correct | wrong, lessonAnswer (the option chosen, as written)
//     flashcard    knew | didnt_know            explanation, example   got_it | still_unclear
//     recap        answered (all questions), score, total, recapAnswers ("s3-q2:1:1;s1-q2:0:0":
//                  question, option chosen as written, 1 right / 0 not), itemIds
//     notes_gap    will_add (the cursor goes to the notes) | not_needed
//     break        took_break (the countdown ran out or "I'm back"), breakMs | skipped ("Not now")
//     every kind   closed, interrupted (the session moved on), session_end
//   marker "lesson_go_to_page" (page): a recap's "Go to page" button
//
//   <LessonsProvider paused={...} onOpenChange={...} onBreakChange={...}> … </LessonsProvider>
//   const lessons = useLessons();   { on, breaksOn, open, shown, held, nextAt, last, triggersFrom }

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
import { useLessonState } from "./LiveState.js";
import { expectedSeconds, useReading, verdictOf } from "./Reading.js";
import { useAttention } from "./Attention.js";
import { useNotesCheck } from "./NotesCheck.js";
import { CHECK_IN_AFTER } from "./CheckIns.js";
import { getCurrentSection } from "../../lib/client/position.js";
import { nowEpochMs } from "../../lib/client/clock.js";
import {
  BREAK_TRIGGERS,
  breakTimerDue,
  liveMoment,
  milestoneDue,
  notAvailable,
  tiredSource,
  triggersFrom,
} from "../../lib/lessons.js";
import { Icon, cx } from "./ui.js";
import "./lessons.css";

export const SHOW_LESSON_NOW = "studylog:show-lesson";
export const SHOW_BREAK_NOW = "studylog:show-break";
export const GO_TO_PAGE = "studylog:go-to-page"; // PdfViewer.js listens: { page }
const LOOK_EVERY_MS = 15000; // how often the live state and the timers are looked at
const SKIMMED_SHARE = 1 / 3; // moved on after less than this share of a section's reading time
const SKIM_MIN_WORDS = 60; // shorter sections (a heading, a short list) don't count (skimmed or read)
const INACTIVE_FOR_BREAK_MS = 60000; // "inactive" this long (so no input for 2.5 minutes), then back
const AFTER_BREAK_MS = 2 * 60000; // the check-in after a break moment

const EMPTY = {
  on: false,
  breaksOn: false,
  open: false,
  shown: 0,
  held: 0,
  nextAt: null,
  last: null,
  triggersFrom: "text",
};
const LessonsContext = createContext(EMPTY);

const checkInAfterBreak = () =>
  window.dispatchEvent(
    new CustomEvent(CHECK_IN_AFTER, {
      detail: { ms: AFTER_BREAK_MS, label: "after_break" },
    }),
  );

export function LessonsProvider({
  paused = false,
  onOpenChange,
  onBreakChange,
  children,
}) {
  const { session, log, onEvent, registerBeforeEnd } = useLogger();
  const live = useLessonState(session?.conditions);
  const reading = useReading();
  const attention = useAttention();
  const notes = useNotesCheck();
  const [lesson, setLesson] = useState(null); // the open card
  const [stats, setStats] = useState({
    shown: 0,
    held: 0,
    lastT: null,
    last: null,
  });
  const on = session?.conditions?.lessons === true;
  const breaksOn = session?.conditions?.breaks === true;
  const sessionId = session?.sessionId;

  const busy = useRef(false);
  const lastT = useRef(null); // the last lesson decision point, on the session's clock
  const lastBreakT = useRef(null); // the last break decision point
  const checkInOpen = useRef(false);
  const noItem = useRef(new Set()); // "trigger:section" with nothing left to show
  const lessonRef = useRef(null);
  const progress = useRef({}); // what the open card has recorded so far (e.g. a recap's answers)
  const pausedRef = useRef(paused);
  const readingRef = useRef(reading);
  const liveRef = useRef(live);
  const attentionRef = useRef(attention.state);
  const notesRef = useRef(notes);
  lessonRef.current = lesson;
  pausedRef.current = paused;
  readingRef.current = reading;
  liveRef.current = live;
  attentionRef.current = attention.state;
  notesRef.current = notes;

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
  // The sections read so far (Reading.js: "read"), in the order of the lecture
  const readIds = () => {
    const { sections, seconds } = readingRef.current;
    return (sections ?? [])
      .filter((s) => verdictOf(seconds[s.id] ?? 0, s.words) === "read")
      .map((s) => s.id);
  };

  // ----- a moment: ask the server -----
  const request = useCallback(
    async (trigger, sectionId, triggerSource) => {
      const isBreak = BREAK_TRIGGERS.includes(trigger);
      if (
        !sessionId ||
        busy.current ||
        (isBreak ? !breaksOn : !on || !sectionId)
      )
        return;
      if (pausedRef.current || lessonRef.current || checkInOpen.current) return;
      if (!isBreak && noItem.current.has(`${trigger}:${sectionId}`)) return;
      const t = sessionT();
      const last = isBreak ? lastBreakT : lastT;
      if (notAvailable(session.conditions, trigger, t, last.current)) return;
      const body = {
        sessionId,
        trigger,
        sectionId: sectionId ?? null,
        t,
        source: triggerSource,
      };
      if (trigger === "milestone") body.readIds = readIds();
      if (trigger === "milestone" && triggerSource === "reading") {
        const { summary, gaps } = notesRef.current;
        body.notesGap = {
          notes: summary?.notes ?? 0,
          missing: gaps?.[sectionId] ?? [],
        };
      }
      busy.current = true;
      try {
        const res = await fetch("/api/lessons", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) return;
        if (data.decision !== "show" && data.decision !== "hold") {
          if (data.reason === "no item left" && !isBreak)
            noItem.current.add(`${trigger}:${sectionId}`);
          if (data.reason === "too soon") last.current = last.current ?? t; // e.g. after a page reload
          setStats((s) => ({ ...s, last: data.reason }));
          return;
        }
        last.current = t;
        const itemIds = data.item.questions
          ? data.item.questions.map((q) => q.id).join(";")
          : data.item.itemIds;
        log("lesson", {
          target: "page",
          label: "decision",
          lessonId: data.lessonId,
          trigger,
          triggerSource,
          ...(sectionId ? { sectionId } : {}),
          decision: data.decision,
          probability: data.probability,
          itemId: data.item.id,
          itemKind: data.item.kind,
          ...(itemIds ? { itemIds } : {}),
        });
        const shown = data.decision === "show";
        setStats((s) => ({
          shown: s.shown + (shown ? 1 : 0),
          held: s.held + (shown ? 0 : 1),
          lastT: isBreak ? s.lastT : t,
          last: data.decision,
        }));
        if (!shown) {
          if (isBreak) checkInAfterBreak();
          return;
        }
        const card = {
          lessonId: data.lessonId,
          item: data.item,
          itemIds,
          sectionId,
          ...(sectionId ? titleOf(sectionId) : {}),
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
            ...(sectionId ? { sectionId } : {}),
            outcome: "interrupted",
            responseMs: 0,
          });
          return;
        }
        progress.current = {};
        setLesson({ ...card, responded: false });
      } catch {
        // offline for a moment: the moment passes
      } finally {
        busy.current = false;
      }
    },
    [on, breaksOn, sessionId, session, log, sessionT],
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
        ...(open.sectionId ? { sectionId: open.sectionId } : {}),
        ...(open.itemIds ? { itemIds: open.itemIds } : {}),
        outcome,
        responseMs: Math.round(nowEpochMs() - open.shownAt),
        ...progress.current,
        ...extra,
      });
      lessonRef.current = { ...open, responded: true };
      setLesson(lessonRef.current);
    },
    [log],
  );
  const close = useCallback(
    (outcome = "closed", extra = {}) => {
      const open = lessonRef.current;
      respond(outcome, extra);
      lessonRef.current = null;
      setLesson(null);
      if (open?.item.kind === "break") {
        onBreakChange?.(false);
        checkInAfterBreak();
      }
    },
    [respond, onBreakChange],
  );
  const noteProgress = useCallback((fields) => {
    progress.current = { ...progress.current, ...fields };
  }, []);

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
  // "I'm stuck", check-ins opening and closing, moving on from a section (skimmed: disengaged;
  // read: a milestone, once per section)
  const milestoned = useRef(new Set());
  useEffect(() => {
    let previous = null;
    return onEvent((event) => {
      if (event.type === "stuck")
        requestRef.current("stuck", sectionHere(), "button");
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
          const spent = seconds[left.id] ?? 0;
          if (spent < SKIMMED_SHARE * expectedSeconds(left.words))
            requestRef.current("disengaged", left.id, "reading");
          else if (
            verdictOf(spent, left.words) === "read" &&
            !milestoned.current.has(left.id)
          ) {
            milestoned.current.add(left.id);
            requestRef.current("milestone", left.id, "reading");
          }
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
      requestRef.current("wrong_note", p.sectionId, "notes");
      break;
    }
  }, [notes.problems]);

  // the live state (text only, or with the camera: see the setting), every 15 s: a confused or
  // disengaged moment, or (breaks on) the camera's tiredness
  useEffect(() => {
    if (!on && !breaksOn) return;
    const timer = setInterval(() => {
      const tired = breaksOn ? tiredSource(liveRef.current) : null;
      if (tired) requestRef.current("break", getCurrentSection(), tired);
      const moment = on ? liveMoment(liveRef.current) : null;
      if (moment)
        requestRef.current(moment.trigger, getCurrentSection(), moment.source);
    }, LOOK_EVERY_MS);
    return () => clearInterval(timer);
  }, [on, breaksOn]);

  // the timers, while the learner is active: milestoneMinutes without a lesson decision point,
  // breakMinutes without a break decision point
  useEffect(() => {
    if (!on && !breaksOn) return;
    const timer = setInterval(() => {
      if (attentionRef.current !== "active") return;
      const t = sessionT();
      if (breakTimerDue(session?.conditions, t, lastBreakT.current))
        requestRef.current("break", getCurrentSection(), "timer");
      else if (on && milestoneDue(session?.conditions, t, lastT.current))
        requestRef.current("milestone", getCurrentSection(), "timer");
    }, LOOK_EVERY_MS);
    return () => clearInterval(timer);
  }, [on, breaksOn, session, sessionT]);

  // back after a long stretch without any input (the tab stayed in front): a break moment
  const inactiveSince = useRef(null);
  useEffect(() => {
    if (!breaksOn) return;
    if (attention.state === "inactive") inactiveSince.current ??= Date.now();
    else if (attention.state === "away") inactiveSince.current = null;
    else if (attention.state === "active") {
      const since = inactiveSince.current;
      inactiveSince.current = null;
      if (since !== null && Date.now() - since >= INACTIVE_FOR_BREAK_MS)
        requestRef.current("break", getCurrentSection(), "inactivity");
    }
  }, [attention.state, breaksOn]);

  // the testing strip's buttons
  useEffect(() => {
    const onTest = () => requestRef.current("test", sectionHere(), "test");
    const onTestBreak = () =>
      requestRef.current("break_test", getCurrentSection(), "test");
    window.addEventListener(SHOW_LESSON_NOW, onTest);
    window.addEventListener(SHOW_BREAK_NOW, onTestBreak);
    return () => {
      window.removeEventListener(SHOW_LESSON_NOW, onTest);
      window.removeEventListener(SHOW_BREAK_NOW, onTestBreak);
    };
  }, []);

  const goToPage = useCallback(
    (page) => {
      log("marker", { target: "page", label: "lesson_go_to_page", page });
      window.dispatchEvent(new CustomEvent(GO_TO_PAGE, { detail: { page } }));
    },
    [log],
  );

  const minutes = session?.conditions?.lessonMinutes ?? 4;
  const from = triggersFrom(session?.conditions);
  const value = useMemo(
    () => ({
      on,
      breaksOn,
      open: Boolean(lesson),
      shown: stats.shown,
      held: stats.held,
      nextAt: stats.lastT === null ? null : stats.lastT + minutes * 60000,
      last: stats.last,
      triggersFrom: from,
    }),
    [on, breaksOn, lesson, stats, minutes, from],
  );

  return (
    <LessonsContext.Provider value={value}>
      {children}
      {lesson && (
        <LessonCard
          lesson={lesson}
          onRespond={respond}
          onClose={close}
          onProgress={noteProgress}
          onGoToPage={goToPage}
          onBreakChange={onBreakChange}
        />
      )}
    </LessonsContext.Provider>
  );
}

export function useLessons() {
  return useContext(LessonsContext);
}

// For the testing strip, e.g. "2 shown, 1 held back, next possible in 3 min; triggers: text only; breaks on"
export function describeLessons(
  { on, breaksOn, open, shown, held, nextAt, last, triggersFrom: from },
  t,
) {
  if (!on && !breaksOn) return "off for this session";
  const wait = nextAt === null ? 0 : Math.ceil((nextAt - t) / 60000);
  const next = wait > 0 ? `, next possible in ${wait} min` : "";
  const note =
    last && !["show", "hold"].includes(last) ? ` (last moment: ${last})` : "";
  const source = from === "text" ? "text only" : "camera when on";
  const lessons = on ? "" : "lessons off, ";
  return `${lessons}${shown} shown, ${held} held back${open ? ", one open" : ""}${next}${note}; triggers: ${source}${breaksOn ? "; breaks on" : ""}`;
}

// ---------------------------------------------------------------- the cards

const HEADINGS = {
  question: "Quick check",
  flashcard: "Flashcard",
  explanation: "In simpler words",
  example: "A worked example",
  recap: "Quick recap",
  notes_gap: "Missing from your notes",
  break: "Time for a short break",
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

// One multiple-choice question: the options, then whether the choice was right
function Choices({ question, seed, picked, onPick }) {
  const order = useMemo(
    () => shuffled(question.options.length, seed),
    [question, seed],
  );
  return (
    <>
      <p className="lessonText">{question.question}</p>
      <div className="lessonOptions" role="group" aria-label="Answers">
        {order.map((i) => {
          const chosen = picked === i;
          const right = picked !== null && i === question.answer;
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
              onClick={() => onPick(i)}
            >
              {question.options[i]}
            </button>
          );
        })}
      </div>
      {picked !== null && (
        <p
          className={cx(
            "lessonFeedback",
            picked === question.answer ? "good" : "bad",
          )}
          role="status"
        >
          {picked === question.answer
            ? "Right."
            : `Not quite. The right answer is: ${question.options[question.answer]}`}
        </p>
      )}
    </>
  );
}

function LessonCard({
  lesson,
  onRespond,
  onClose,
  onProgress,
  onGoToPage,
  onBreakChange,
}) {
  const { item } = lesson;
  const [onBreak, setOnBreak] = useState(false);
  const headingId = `lesson-${lesson.lessonId}`;

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !onBreak && onClose("closed");
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onBreak]);

  if (item.kind === "break" && onBreak) {
    return (
      <BreakTime
        lesson={lesson}
        onDone={(breakMs) => {
          setOnBreak(false);
          onClose("took_break", { breakMs });
        }}
      />
    );
  }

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
          {lesson.title && item.kind !== "break" && (
            <p className="lessonAbout">
              {item.kind === "recap"
                ? "What you have read so far"
                : `About ${lesson.number}. ${lesson.title}`}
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
        <OneQuestion lesson={lesson} onRespond={onRespond} onClose={onClose} />
      )}

      {item.kind === "flashcard" && (
        <Flashcard item={item} onRespond={onRespond} onClose={onClose} />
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

      {item.kind === "recap" && (
        <Recap
          lesson={lesson}
          onRespond={onRespond}
          onClose={onClose}
          onProgress={onProgress}
          onGoToPage={onGoToPage}
        />
      )}

      {item.kind === "notes_gap" && (
        <>
          <p className="lessonText">
            Your notes don&apos;t mention{" "}
            {item.ideas.length === 1 ? "this key idea" : "these key ideas"} of
            the section yet:
          </p>
          <ul className="lessonIdeas">
            {item.ideas.map((idea) => (
              <li key={idea}>{idea}</li>
            ))}
          </ul>
          <div className="lessonActions">
            <button
              type="button"
              className="button primary small"
              onClick={() => {
                onRespond("will_add");
                onClose();
                const box = document.querySelector(
                  "textarea[data-log-target=notes]",
                );
                if (box) {
                  box.focus();
                  box.setSelectionRange(box.value.length, box.value.length);
                }
              }}
            >
              I&apos;ll add it
            </button>
            <button
              type="button"
              className="button secondary small"
              onClick={() => (onRespond("not_needed"), onClose())}
            >
              Not needed
            </button>
          </div>
        </>
      )}

      {item.kind === "break" && (
        <>
          <p className="lessonText">
            You have been at it for a while. A {breakWords(item.seconds)} break
            helps you stay focused.
          </p>
          <ul className="lessonIdeas">
            <li>Stand up and stretch</li>
            <li>Look at something far away</li>
            <li>Take a few slow breaths</li>
          </ul>
          <div className="lessonActions">
            <button
              type="button"
              className="button primary small"
              onClick={() => {
                setOnBreak(true);
                onBreakChange?.(true);
              }}
            >
              Start the break
            </button>
            <button
              type="button"
              className="button secondary small"
              onClick={() => onClose("skipped")}
            >
              Not now
            </button>
          </div>
        </>
      )}
    </section>
  );
}

const breakWords = (seconds) =>
  seconds % 60 === 0 ? `${seconds / 60}-minute` : `${seconds}-second`;

function OneQuestion({ lesson, onRespond, onClose }) {
  const [picked, setPicked] = useState(null); // the option chosen (as written)
  const { item } = lesson;
  return (
    <>
      <Choices
        question={item}
        seed={lesson.lessonId}
        picked={picked}
        onPick={(i) => {
          setPicked(i);
          onRespond(i === item.answer ? "correct" : "wrong", {
            lessonAnswer: i,
          });
        }}
      />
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
  );
}

function Flashcard({ item, onRespond, onClose }) {
  const [flipped, setFlipped] = useState(false);
  return (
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
  );
}

// A recap: the questions one at a time, then the score and where to look again
function Recap({ lesson, onRespond, onClose, onProgress, onGoToPage }) {
  const questions = lesson.item.questions;
  const [at, setAt] = useState(0);
  const [answers, setAnswers] = useState([]); // the option chosen for each question so far
  const done = answers.length === questions.length && at >= questions.length;
  const score = answers.filter((a, i) => a === questions[i].answer).length;
  const record = (list) => ({
    score: list.filter((a, i) => a === questions[i].answer).length,
    total: questions.length,
    recapAnswers: list
      .map(
        (a, i) =>
          `${questions[i].id}:${a}:${a === questions[i].answer ? 1 : 0}`,
      )
      .join(";"),
  });

  if (done) {
    const wrong = questions.filter((q, i) => answers[i] !== q.answer);
    return (
      <>
        <p className="lessonScore" role="status">
          {score} of {questions.length} right
          {score === questions.length ? ". Well done." : "."}
        </p>
        {wrong.length > 0 && (
          <ul className="lessonLookAgain">
            {wrong.map((q) => (
              <li key={q.id}>
                <span>{q.question}</span>
                {q.page && (
                  <button
                    type="button"
                    className="tableLink"
                    onClick={() => onGoToPage(q.page)}
                  >
                    Go to page {q.page}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="lessonActions">
          <button
            type="button"
            className="button primary small"
            onClick={() => onClose()}
          >
            Done
          </button>
        </div>
      </>
    );
  }

  const question = questions[at];
  const picked = answers.length > at ? answers[at] : null;
  return (
    <>
      <p className="lessonProgress">
        Question {at + 1} of {questions.length}
      </p>
      <Choices
        key={question.id}
        question={question}
        seed={`${lesson.lessonId}:${question.id}`}
        picked={picked}
        onPick={(i) => {
          const next = [...answers, i];
          setAnswers(next);
          onProgress(record(next));
          if (next.length === questions.length)
            onRespond("answered", record(next));
        }}
      />
      {picked !== null && (
        <div className="lessonActions">
          <button
            type="button"
            className="button primary small"
            onClick={() => setAt(at + 1)}
          >
            {at + 1 < questions.length ? "Next question" : "See my score"}
          </button>
        </div>
      )}
    </>
  );
}

// The break itself: the lecture covered, a countdown, "I'm back"
function BreakTime({ lesson, onDone }) {
  const seconds = lesson.item.seconds ?? 60;
  const startedAt = useRef(Date.now());
  const [left, setLeft] = useState(seconds);
  const backButton = useRef(null);

  useEffect(() => {
    backButton.current?.focus();
    const timer = setInterval(() => {
      const passed = Math.floor((Date.now() - startedAt.current) / 1000);
      setLeft(Math.max(0, seconds - passed));
    }, 250);
    return () => clearInterval(timer);
  }, [seconds]);

  const over = left === 0;
  const finish = () => onDone(Date.now() - startedAt.current);
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;

  return (
    <div
      className="breakOverlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby={`break-${lesson.lessonId}`}
    >
      <div className="breakBox">
        <h2 id={`break-${lesson.lessonId}`}>
          {over ? "Break over" : "Short break"}
        </h2>
        <p className="breakClock" aria-live="off">
          {clock}
        </p>
        <p className="breakHint">
          {over
            ? "Ready to go on?"
            : "Stand up, stretch, look into the distance, breathe slowly."}
        </p>
        <button
          type="button"
          ref={backButton}
          className="button primary"
          onClick={finish}
        >
          {over ? "Continue" : "I'm back"}
        </button>
      </div>
    </div>
  );
}
