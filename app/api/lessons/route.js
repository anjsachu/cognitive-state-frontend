// app/api/lessons/route.js
// POST /api/lessons — a moment where a micro-lesson might help (step 3, see lib/lessons.js).
// The browser (components/study/Lessons.js) says what happened and where; the server decides,
// so the random hold-back and the items already shown can't be changed in the browser, and only
// the one item shown ever leaves the server (the item bank also holds the quiz's questions).
//
// Body:  { sessionId, trigger, sectionId, t }   t: ms since the session started (the browser's clock)
// Reply: { ok, decision: "off" | "none", reason }
//        { ok, decision: "show", lessonId, probability, item: { id, kind, ...its content } }
//        { ok, decision: "hold", lessonId, probability, item: { id, kind } }   (would have been shown)
//
// Kept with the session: lessonsUsed (the items shown), lessonLastT (the last decision point, on
// the session's clock) and lessonDecisions (how many). The browser records each decision and the
// learner's response as lesson events.

import { randomBytes, randomInt } from "node:crypto";
import { getDb, COLLECTIONS } from "../../../lib/mongodb.js";
import { TRIGGERS, decideLesson, publicItem } from "../../../lib/lessons.js";
import { readJson, ok, fail, serverError } from "../../../lib/http.js";

const MAX_PER_MINUTE = 20; // requests per session per minute
const recent = new Map(); // sessionId → times of the requests in the last minute

function allow(sessionId, now) {
  const times = (recent.get(sessionId) ?? []).filter(
    (time) => now - time < 60000,
  );
  if (times.length >= MAX_PER_MINUTE) return false;
  times.push(now);
  recent.set(sessionId, times);
  if (recent.size > 1000) {
    for (const [id, list] of recent)
      if (now - list.at(-1) > 60000) recent.delete(id);
  }
  return true;
}

// A number from 0 to 1 (not 1) from the operating system's random source
const random = () => randomInt(0, 1000000) / 1000000;

export async function POST(request) {
  const body = await readJson(request);
  const { sessionId, trigger, sectionId, t } = body ?? {};
  if (typeof sessionId !== "string" || sessionId.length > 100)
    return fail(400, "sessionId is required");
  if (!TRIGGERS.includes(trigger))
    return fail(400, `trigger must be one of ${TRIGGERS.join(", ")}`);
  if (typeof sectionId !== "string" || !/^s\d{1,3}$/.test(sectionId))
    return fail(400, "sectionId looks wrong");
  if (typeof t !== "number" || !Number.isFinite(t) || t < 0)
    return fail(400, "t must be the time in the session (ms)");

  try {
    const db = await getDb();
    const sessions = db.collection(COLLECTIONS.sessions);
    const session = await sessions.findOne(
      { sessionId },
      {
        projection: {
          status: 1,
          contentMap: 1,
          conditions: 1,
          lessonsUsed: 1,
          lessonLastT: 1,
          lessonDecisions: 1,
        },
      },
    );
    if (!session) return fail(404, "unknown session");
    if (session.status !== "active") return fail(409, "This session has ended");
    if (!allow(sessionId, Date.now()))
      return fail(429, "Too many requests in a short time");

    const used = Array.isArray(session.lessonsUsed) ? session.lessonsUsed : [];
    const result = decideLesson({
      conditions: session.conditions,
      contentMap: session.contentMap,
      used,
      lastT: session.lessonLastT ?? null,
      t,
      trigger,
      sectionId,
      random,
    });
    if (result.decision === "off" || result.decision === "none")
      return ok(result);

    const shown = result.decision === "show";
    await sessions.updateOne(
      { sessionId },
      {
        $set: {
          lessonLastT: t,
          lessonsUsed: shown ? [...used, result.item.id] : used,
        },
        $inc: { lessonDecisions: 1 },
      },
    );
    return ok({
      decision: result.decision,
      lessonId: `L${randomBytes(4).toString("hex")}`,
      probability: result.probability,
      item: shown
        ? publicItem(result.item)
        : { id: result.item.id, kind: result.item.kind },
    });
  } catch (err) {
    return serverError(err, "POST /api/lessons");
  }
}
