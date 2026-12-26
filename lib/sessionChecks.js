// lib/sessionChecks.js
// Checks that one session's data was stored correctly.
// Used by the researcher page /api/admin/check.

import { FIELD_TYPES, CONTENT_FIELDS } from "./eventSchema.js";

// Fields the server adds to every event, on top of FIELD_TYPES
const SERVER_FIELDS = ["_id", "sessionId", "participantCode", "receivedAt"];
const ALLOWED_FIELDS = new Set([...Object.keys(FIELD_TYPES), ...SERVER_FIELDS]);

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function countBy(list, field) {
  const counts = {};
  for (const item of list) {
    const key = item[field] ?? "(none)";
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/**
 * @param session  the session document
 * @param events   all its events, sorted by seq
 * @param camera   its camera-feature chunks ({ frames } each), or null to skip those checks
 * @returns { allPassed, summary, eventsByType, eventsByTarget, checks, notes }
 */
export function checkSession(session, events, camera = null) {
  const checks = [];
  const notes = [];
  const check = (name, passed, detail) =>
    checks.push(passed ? { name, passed } : { name, passed, detail });

  // 1. Something was stored, and it matches the session's own counter
  check("events stored", events.length > 0, "no events for this session yet");
  check(
    "events in database match the session counter",
    events.length === session.eventCount,
    `database has ${events.length}, session says ${session.eventCount}`,
  );

  // 2. No gaps in sequence numbers
  const seqs = new Set(events.map((e) => e.seq));
  const maxSeq = events.length ? events[events.length - 1].seq : -1;
  const missing = [];
  for (let s = 0; s <= maxSeq; s++) if (!seqs.has(s)) missing.push(s);
  check(
    "no gaps in sequence numbers",
    missing.length === 0,
    `${missing.length} missing, first ones: ${missing.slice(0, 10).join(", ")}`,
  );

  // 3. Only known fields (so no raw letters or key codes slipped in)
  const unknown = new Set();
  for (const e of events) {
    for (const field of Object.keys(e))
      if (!ALLOWED_FIELDS.has(field)) unknown.add(field);
  }
  check(
    "only known fields stored",
    unknown.size === 0,
    `unexpected fields: ${[...unknown].join(", ")}`,
  );

  // 4. Key events carry a category only
  const keyEvents = events.filter(
    (e) => e.type === "keydown" || e.type === "keyup",
  );
  const keyProblems = keyEvents.filter(
    (e) => !e.keyCat || CONTENT_FIELDS.some((f) => f in e),
  );
  check(
    "key events store only a category, never text",
    keyProblems.length === 0,
    `${keyProblems.length} key event(s) with a missing category or text (first seq ${keyProblems[0]?.seq})`,
  );

  // 5. No text stored without consent
  const withText = events.filter((e) => CONTENT_FIELDS.some((f) => f in e));
  if (session.consent?.storeText === true) {
    notes.push(`text consent given: ${withText.length} event(s) carry text`);
  } else {
    check(
      "no text stored without consent",
      withText.length === 0,
      `${withText.length} event(s) carry text`,
    );
  }

  // 5b. The camera-feature dataset: none without consent, and all of it counted in the session
  if (camera) {
    const frames = camera.reduce((sum, c) => sum + (c.frames ?? 0), 0);
    if (session.consent?.cameraFeatures === true) {
      notes.push(
        `camera data consent given: ${camera.length} chunk(s), ${frames} frames (${Math.round(frames / 600)} min)`,
      );
      check(
        "camera data matches the session counter",
        frames === (session.cameraFeatureFrames ?? 0),
        `database has ${frames} frames, session says ${session.cameraFeatureFrames ?? 0}`,
      );
    } else {
      check(
        "no camera data stored without consent",
        camera.length === 0,
        `${camera.length} chunk(s) stored`,
      );
    }
  }

  // 6. Times only go forward
  let backwards = 0;
  for (let i = 1; i < events.length; i++)
    if (events[i].t < events[i - 1].t) backwards++;
  check(
    "time never goes backwards between events",
    backwards === 0,
    `${backwards} time(s) it does`,
  );

  // 7. With text consent: rebuilding the notes from the edits must give exactly each snapshot.
  //    This proves no edit was lost or recorded wrongly.
  if (session.consent?.storeText === true) {
    let rebuilt = null; // unknown until the first snapshot
    let compared = 0;
    let mismatches = 0;
    let firstMismatchSeq = null;
    for (const e of events) {
      if (e.target !== "notes") continue;
      if (e.type === "snapshot" && typeof e.text === "string") {
        if (rebuilt !== null) {
          compared += 1;
          if (rebuilt !== e.text) {
            mismatches += 1;
            firstMismatchSeq ??= e.seq;
          }
        }
        rebuilt = e.text; // start again from the snapshot
      } else if (e.type === "edit" && rebuilt !== null) {
        const at = e.caret ?? 0;
        rebuilt =
          rebuilt.slice(0, at) +
          (e.insertedText ?? "") +
          rebuilt.slice(at + (e.removed ?? 0));
      }
    }
    if (compared > 0) {
      check(
        "notes rebuilt from the edits match every snapshot",
        mismatches === 0,
        `${mismatches} of ${compared} snapshot(s) differ (first at seq ${firstMismatchSeq})`,
      );
    } else {
      notes.push(
        "fewer than two snapshots of the notes, so the rebuild check was skipped",
      );
    }
  }

  // 8. Every AI answer belongs to a question that was asked before it
  const questions = events.filter((e) => e.type === "ai_question");
  const answers = events.filter((e) => e.type === "ai_answer_shown");
  if (questions.length > 0 || answers.length > 0) {
    const askedAt = new Map(questions.map((q) => [q.chatId, q.seq]));
    const orphans = answers.filter((a) => !(askedAt.get(a.chatId) < a.seq));
    check(
      "every AI answer belongs to an earlier question",
      orphans.length === 0,
      `${orphans.length} answer(s) without a question (first at seq ${orphans[0]?.seq})`,
    );
    const waits = answers
      .map((a) => a.responseMs)
      .filter((ms) => typeof ms === "number");
    const answered = new Set(answers.map((a) => a.chatId));
    notes.push(
      `AI: ${questions.length} question(s), ${answers.length} answer(s) shown` +
        `, ${questions.filter((q) => !answered.has(q.chatId)).length} without an answer` +
        (waits.length ? `, median wait ${Math.round(median(waits))} ms` : ""),
    );
  }

  // 9. Camera and microphone changes, as information
  const mediaChanges = events.filter(
    (e) => e.type === "modality" && e.label !== "start",
  );
  if (mediaChanges.length > 0) {
    notes.push(
      `camera/microphone: ${mediaChanges.map((e) => e.label).join(", ")}`,
    );
  }

  // 10. Typing rhythm, as a sanity check
  const downs = keyEvents
    .filter((e) => e.type === "keydown" && !e.repeat)
    .map((e) => e.t);
  const gaps = downs
    .slice(1)
    .map((t, i) => t - downs[i])
    .filter((g) => g < 2000);
  const medianGap = median(gaps);
  notes.push(
    medianGap === null
      ? "not enough typing to judge the rhythm"
      : `median time between key presses: ${Math.round(medianGap)} ms (typing bursts only)`,
  );

  const lastT = events.length ? Math.max(...events.map((e) => e.t)) : 0;

  return {
    allPassed: checks.every((c) => c.passed),
    summary: {
      sessionId: session.sessionId,
      participantCode: session.participantCode,
      materialId: session.materialId ?? null,
      status: session.status,
      endReason: session.endReason ?? null,
      startedAt: session.serverStartedAt,
      endedAt: session.endedAt ?? null,
      consent: session.consent,
      keyboardType: session.device?.keyboardType ?? null,
      timerResolutionMs: session.device?.timerResolutionMs ?? null,
      minutesOfEvents: Number((lastT / 60000).toFixed(1)),
      eventCount: session.eventCount,
      duplicateCount: session.duplicateCount,
      rejectedCount: session.rejectedCount,
      lastSeq: session.lastSeq,
    },
    eventsByType: countBy(events, "type"),
    eventsByTarget: countBy(events, "target"),
    checks,
    notes,
  };
}
