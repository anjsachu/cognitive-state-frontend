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

export function triggersFrom(conditions) {
  return conditions?.lessonSource === "text" ? "text" : "camera";
}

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

export function tiredSource(state) {
  const alertness = state?.alertness;
  return alertness &&
    (alertness.value === "low_vigilant" || alertness.value === "drowsy")
    ? alertness.source
    : null;
}

export const PREFERENCE = {
  stuck: ["explanation", "example", "flashcard", "question"],
  wrong_note: ["explanation", "question", "flashcard", "example"],
  confused: ["explanation", "example", "flashcard", "question"],
  disengaged: ["question", "flashcard", "explanation", "example"],
  milestone: ["question", "flashcard", "explanation", "example"],
  test: ["explanation", "flashcard", "question", "example"],
};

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

export function milestoneDue(conditions, t, lastT) {
  const minutes = conditions?.milestoneMinutes ?? 0;
  if (!(minutes > 0)) return false;
  return t - (Number.isFinite(lastT) ? lastT : 0) >= minutes * 60000;
}

export function breakTimerDue(conditions, t, lastBreakT) {
  const minutes = conditions?.breakMinutes ?? 0;
  if (conditions?.breaks !== true || !(minutes > 0)) return false;
  return t - (Number.isFinite(lastBreakT) ? lastBreakT : 0) >= minutes * 60000;
}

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

export function usedIds(item) {
  if (item.kind === "recap") return item.questions.map((q) => q.id);
  if (item.kind === "break") return [];
  return [item.id];
}

export function itemIdsOf(item) {
  return item.kind === "recap"
    ? item.questions.map((q) => q.id).join(";")
    : null;
}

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
