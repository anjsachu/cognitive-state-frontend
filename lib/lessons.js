// lib/lessons.js
// Micro-lessons (step 3): short learning activities from the content map's item bank (a check
// question, a flashcard, a simpler explanation or a worked example), offered when a learner seems
// to need help, or, by chance, held back, so their effect can be measured (a micro-randomised
// trial). The browser notices the moments (components/study/Lessons.js); the server decides
// (app/api/lessons/route.js) with the rules below. It imports nothing, so both can use it.
//
// Triggers: the moments a lesson might help
//   stuck       the learner pressed "I'm stuck": always a lesson (if one is left), never held back
//   wrong_note  the notes check judged a note wrong or partly correct (NotesCheck.js)
//   confused    the live state's confusion or frustration became high (LiveState.js)
//   disengaged  the live state's boredom became high or its engagement low, or the learner moved
//               on from a section after seeing it for less than a third of its reading time
//   test        the testing strip's "Show a lesson" button: always a lesson, not part of the study
//
// A moment is a decision point when micro-lessons are on for the session, and (except stuck and
// test) it is at least START_MINUTES into the session and at least `lessonMinutes` after the last
// decision point, and the section still has an item that wasn't shown yet (never a quiz question).
// At a decision point the server flips a weighted coin: the lesson is shown with probability
// 1 - lessonHoldBack / 100, otherwise held back (recorded with the item that would have been shown).

export const TRIGGERS = [
  "stuck",
  "wrong_note",
  "confused",
  "disengaged",
  "test",
];
export const ALWAYS_SHOWN = ["stuck", "test"];
export const START_MINUTES = 2;

// Which kind of item suits which moment, best first
export const PREFERENCE = {
  stuck: ["explanation", "example", "flashcard", "question"],
  wrong_note: ["explanation", "question", "flashcard", "example"],
  confused: ["explanation", "example", "flashcard", "question"],
  disengaged: ["question", "flashcard", "explanation", "example"],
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

/**
 * Whether a moment can be a decision point on the session's clock (t: ms since the session started).
 * @returns null when it can, else the reason: "off", "too early", "too soon"
 */
export function notAvailable(conditions, trigger, t, lastT) {
  if (conditions?.lessons !== true) return "off";
  if (ALWAYS_SHOWN.includes(trigger)) return null;
  if (t < START_MINUTES * 60000) return "too early";
  const minutes = conditions.lessonMinutes ?? 4;
  if (Number.isFinite(lastT) && t - lastT < minutes * 60000) return "too soon";
  return null;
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
  random,
}) {
  const reason = notAvailable(conditions, trigger, t, lastT);
  if (reason === "off") return { decision: "off", reason };
  if (reason) return { decision: "none", reason };
  const section = contentMap?.sections?.find((s) => s.id === sectionId);
  if (!section) return { decision: "none", reason: "no section" };
  const item = pickItem(section, trigger, used);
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

/** What the browser gets of a shown item (only this one item, never the item bank). */
export function publicItem(item) {
  const fields = {
    question: ["question", "options", "answer"],
    flashcard: ["front", "back"],
    explanation: ["text"],
    example: ["text"],
  };
  const out = { id: item.id, kind: item.kind };
  for (const key of fields[item.kind] ?? []) out[key] = item[key];
  return out;
}
