// lib/lessons.js
// Micro-lessons (step 3): short learning activities from the content map's item bank, offered when
// a learner seems to need help or reaches a milestone, or, by chance, held back, so their effect
// can be measured (a micro-randomised trial). Also the adaptive break. The browser notices the
// moments (components/study/Lessons.js); the server decides (app/api/lessons/route.js) with the
// rules below. It imports nothing, so both can use it.
//
// Lesson set 2 (LESSON_SET, stored with every session; sessions without it had set 1: one item at
// a time, triggers stuck, wrong_note, confused, disengaged):
//   question     a check question                 flashcard    a flashcard
//   explanation  the section in simpler words     example      a worked example
//   recap        up to 3 check questions: one from the section just read, the others from
//                sections read before (the earliest first), then the score
//   notes_gap    "missing from your notes": up to 2 key ideas of the section just read that the
//                notes don't mention yet (only for learners who take notes)
//   break        a 1-minute break (breakSeconds), with the lecture covered
//
// Triggers: the moments
//   stuck       the learner pressed "I'm stuck": always a lesson (if one is left), never held back
//   wrong_note  the notes check judged a note wrong or partly correct (NotesCheck.js)
//   confused    the live state's confusion or frustration became high (LiveState.js)
//   disengaged  the live state's boredom became high or its engagement low, or the learner moved
//               on from a section after seeing it for less than a third of its reading time
//   milestone   reading progress, not a state: the learner moved on from a section they had read
//               (on screen for at least the "read" share of its reading time, lib/reading.json), or
//               milestoneMinutes went by without any decision point (the timer). It gets
//               "missing from your notes" (reading milestones of note takers whose notes miss a key
//               idea of that section), else a recap (at least 2 questions left), else one item.
//   break       the learner seems tired: back after a long stretch without any input, the camera's
//               alertness low vigilant or drowsy (only with "camera when on"), or breakMinutes went
//               by (the break timer). Only when breaks are on (conditions.breaks).
//   test        the testing strip's "Show a lesson" button: always a lesson, not part of the study
//   break_test  the testing strip's "Show a break" button: always a break, not part of the study
//
// Where confused, disengaged and the camera's tiredness come from is the session's setting
// "lesson triggers from" (conditions.lessonSource): "text" = only the text side (the AI's labels of
// the learner's questions); "camera" = the camera when it is on, otherwise the text. Sessions
// started before the setting existed worked like "camera". The browser records what noticed each
// moment (triggerSource).
//
// A lesson moment is a decision point when micro-lessons are on for the session, and (except stuck
// and test) it is at least START_MINUTES into the session and at least `lessonMinutes` after the last
// lesson decision point, and there is something left to show (never a quiz question). A break
// moment is one when breaks are on, at least BREAK_START_MINUTES into the session and at least
// BREAK_GAP_MINUTES after the last break decision point; breaks and lessons are spaced separately.
// At a decision point the server flips a weighted coin: shown with probability
// 1 - lessonHoldBack / 100, otherwise held back (recorded with what would have been shown).

export const LESSON_SET = "lessons-2";

export const TRIGGERS = [
  "stuck",
  "wrong_note",
  "confused",
  "disengaged",
  "milestone",
  "break",
  "test",
  "break_test",
];
export const ALWAYS_SHOWN = ["stuck", "test", "break_test"];
export const BREAK_TRIGGERS = ["break", "break_test"];
// What noticed a moment (recorded as triggerSource)
export const SOURCES = [
  "button",
  "notes",
  "reading",
  "timer",
  "text",
  "camera",
  "voice",
  "fusion",
  "inactivity",
  "test",
];

export const START_MINUTES = 2;
export const BREAK_START_MINUTES = 10;
export const BREAK_GAP_MINUTES = 15;
export const RECAP_MAX = 3;
export const RECAP_MIN = 2;
export const GAP_MAX_IDEAS = 2;

/** "text" or "camera": which view of the live state the lessons look at (see above). */
export function triggersFrom(conditions) {
  return conditions?.lessonSource === "text" ? "text" : "camera";
}

/**
 * From the live state ({ confusion: { value, source } | null, ... }): a confused or disengaged
 * moment and the source of the state that fired it, or null.
 */
export function liveMoment(state) {
  const high = (estimate) => estimate?.value === "high";
  const fired = high(state?.confusion)
    ? state.confusion
    : high(state?.frustration)
      ? state.frustration
      : null;
  if (fired) return { trigger: "confused", source: fired.source };
  const off = high(state?.boredom)
    ? state.boredom
    : state?.engagement?.value === "low"
      ? state.engagement
      : null;
  if (off) return { trigger: "disengaged", source: off.source };
  return null;
}

/** From the live state: the source of a tired alertness (low vigilant or drowsy), or null. */
export function tiredSource(state) {
  const alertness = state?.alertness;
  return alertness &&
    (alertness.value === "low_vigilant" || alertness.value === "drowsy")
    ? alertness.source
    : null;
}

// Which kind of single item suits which moment, best first
export const PREFERENCE = {
  stuck: ["explanation", "example", "flashcard", "question"],
  wrong_note: ["explanation", "question", "flashcard", "example"],
  confused: ["explanation", "example", "flashcard", "question"],
  disengaged: ["question", "flashcard", "explanation", "example"],
  milestone: ["question", "flashcard", "explanation", "example"],
  test: ["explanation", "flashcard", "question", "example"],
};

/** The next item of a section for a moment: the best kind not shown yet, never a quiz question. */
export function pickItem(section, trigger, used = []) {
  const order = PREFERENCE[trigger] ?? PREFERENCE.test;
  const left = (section?.items ?? []).filter(
    (item) =>
      !item.forQuiz && !used.includes(item.id) && order.includes(item.kind),
  );
  left.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return left[0] ?? null;
}

const openQuestion = (section, used) =>
  (section?.items ?? []).find(
    (item) =>
      item.kind === "question" && !item.forQuiz && !used.includes(item.id),
  ) ?? null;

/**
 * A recap for a milestone: a check question from the section just read, then one from each section
 * read before it (readIds, in reading order: the earliest first), up to RECAP_MAX; null when fewer
 * than RECAP_MIN questions are left. Never a quiz question, never one shown before.
 */
export function pickRecap(contentMap, sectionId, readIds = [], used = []) {
  const sections = contentMap?.sections ?? [];
  const byId = new Map(sections.map((s) => [s.id, s]));
  const order = [sectionId, ...readIds.filter((id) => id !== sectionId)];
  const questions = [];
  for (const id of order) {
    const question = openQuestion(byId.get(id), used);
    if (question) questions.push({ ...question, sectionId: id });
    if (questions.length >= RECAP_MAX) break;
  }
  if (questions.length < RECAP_MIN) return null;
  return { id: `${sectionId}-recap`, kind: "recap", questions };
}

/**
 * "Missing from your notes" for a reading milestone: up to GAP_MAX_IDEAS key ideas of the section
 * (by their position in the content map's keyIdeas) that the notes don't mention, for learners who
 * have notes at all. notesGap: { notes: pieces in the notes now, missing: [key idea positions] }.
 * Once per section.
 */
export function pickNotesGap(section, notesGap, used = []) {
  if (!section || !(notesGap?.notes > 0)) return null;
  const id = `${section.id}-gap`;
  if (used.includes(id)) return null;
  const ideas = (notesGap.missing ?? [])
    .map((i) => section.keyIdeas?.[i])
    .filter((idea) => typeof idea === "string" && idea.trim())
    .slice(0, GAP_MAX_IDEAS);
  return ideas.length
    ? { id, kind: "notes_gap", ideas, page: section.start?.page ?? null }
    : null;
}

/**
 * Whether the timer milestone is due: milestoneMinutes (conditions; 0 = no timer) since the last
 * decision point, or since the session started if there was none yet. t, lastT: ms on the session's clock.
 */
export function milestoneDue(conditions, t, lastT) {
  const minutes = conditions?.milestoneMinutes ?? 0;
  if (!(minutes > 0)) return false;
  return t - (Number.isFinite(lastT) ? lastT : 0) >= minutes * 60000;
}

/** Whether the break timer is due: breakMinutes (0 = no timer) since the last break decision or the start. */
export function breakTimerDue(conditions, t, lastBreakT) {
  const minutes = conditions?.breakMinutes ?? 0;
  if (conditions?.breaks !== true || !(minutes > 0)) return false;
  return t - (Number.isFinite(lastBreakT) ? lastBreakT : 0) >= minutes * 60000;
}

/**
 * Whether a moment can be a decision point on the session's clock (t: ms since the session started).
 * lastT: the last lesson decision point; for breaks, the last break decision point.
 * @returns null when it can, else the reason: "off", "too early", "too soon"
 */
export function notAvailable(conditions, trigger, t, lastT) {
  if (BREAK_TRIGGERS.includes(trigger)) {
    if (conditions?.breaks !== true) return "off";
    if (trigger === "break_test") return null;
    if (t < BREAK_START_MINUTES * 60000) return "too early";
    if (Number.isFinite(lastT) && t - lastT < BREAK_GAP_MINUTES * 60000)
      return "too soon";
    return null;
  }
  if (conditions?.lessons !== true) return "off";
  if (ALWAYS_SHOWN.includes(trigger)) return null;
  if (t < START_MINUTES * 60000) return "too early";
  const minutes = conditions.lessonMinutes ?? 4;
  if (Number.isFinite(lastT) && t - lastT < minutes * 60000) return "too soon";
  return null;
}

/** What a moment would show, or null: see the lesson kinds above. */
export function pickFor({
  conditions,
  contentMap,
  used = [],
  trigger,
  sectionId,
  source,
  readIds,
  notesGap,
}) {
  if (BREAK_TRIGGERS.includes(trigger)) {
    return {
      id: "break",
      kind: "break",
      seconds: conditions?.breakSeconds ?? 60,
    };
  }
  const section = contentMap?.sections?.find((s) => s.id === sectionId);
  if (!section) return null;
  if (trigger === "milestone") {
    return (
      (source === "reading" ? pickNotesGap(section, notesGap, used) : null) ??
      pickRecap(contentMap, sectionId, readIds, used) ??
      pickItem(section, trigger, used)
    );
  }
  return pickItem(section, trigger, used);
}

/**
 * The decision at a moment.
 * @param random  a function giving a number from 0 (inclusive) to 1 (exclusive)
 * @returns { decision: "off" | "none", reason } or { decision: "show" | "hold", probability, item }
 */
export function decideLesson({
  conditions,
  contentMap,
  used = [],
  lastT = null,
  t,
  trigger,
  sectionId,
  source,
  readIds,
  notesGap,
  random,
}) {
  const reason = notAvailable(conditions, trigger, t, lastT);
  if (reason === "off") return { decision: "off", reason };
  if (reason) return { decision: "none", reason };
  if (
    !BREAK_TRIGGERS.includes(trigger) &&
    !contentMap?.sections?.some((s) => s.id === sectionId)
  ) {
    return { decision: "none", reason: "no section" };
  }
  const item = pickFor({
    conditions,
    contentMap,
    used,
    trigger,
    sectionId,
    source,
    readIds,
    notesGap,
  });
  if (!item) return { decision: "none", reason: "no item left" };
  const holdBack = Math.min(100, Math.max(0, conditions.lessonHoldBack ?? 50));
  const probability = ALWAYS_SHOWN.includes(trigger)
    ? 1
    : Math.round(100 - holdBack) / 100;
  return {
    decision: random() < probability ? "show" : "hold",
    probability,
    item,
  };
}

/** The ids an item uses up when shown: its own, or a recap's questions. */
export function usedIds(item) {
  if (item.kind === "recap") return item.questions.map((q) => q.id);
  if (item.kind === "break") return [];
  return [item.id];
}

/** The content-map items an item stands for, as one string for the record ("s3-q2;s1-q2"). */
export function itemIdsOf(item) {
  return item.kind === "recap"
    ? item.questions.map((q) => q.id).join(";")
    : null;
}

/** What the browser gets of a shown item (only this one item, never the item bank). */
export function publicItem(item) {
  const fields = {
    question: ["question", "options", "answer"],
    flashcard: ["front", "back"],
    explanation: ["text"],
    example: ["text"],
    notes_gap: ["ideas", "page"],
    break: ["seconds"],
  };
  const out = { id: item.id, kind: item.kind };
  if (item.kind === "recap") {
    out.questions = item.questions.map((q) => ({
      id: q.id,
      sectionId: q.sectionId,
      question: q.question,
      options: q.options,
      answer: q.answer,
      page: q.page ?? null,
    }));
    return out;
  }
  for (const key of fields[item.kind] ?? []) out[key] = item[key];
  return out;
}
