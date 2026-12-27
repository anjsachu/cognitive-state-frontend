import { randomBytes, randomInt } from "node:crypto";
import { getDb, COLLECTIONS } from "../../../lib/mongodb.js";
import {
  TRIGGERS,
  BREAK_TRIGGERS,
  SOURCES,
  decideLesson,
  publicItem,
  usedIds,
  itemIdsOf,
} from "../../../lib/lessons.js";
import { readJson, ok, fail, serverError } from "../../../lib/http.js";

const MAX_PER_MINUTE = 20;
const recent = new Map();
const SECTION_ID = /^s\d{1,3}$/;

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

const random = () => randomInt(0, 1000000) / 1000000;

function readExtras({ source, readIds, notesGap }) {
  if (source !== undefined && !SOURCES.includes(source)) return null;
  if (
    readIds !== undefined &&
    (!Array.isArray(readIds) ||
      readIds.length > 100 ||
      !readIds.every((id) => SECTION_ID.test(id)))
  )
    return null;
  if (notesGap !== undefined) {
    const missing = notesGap?.missing ?? [];
    if (
      typeof notesGap !== "object" ||
      !Number.isInteger(notesGap.notes) ||
      notesGap.notes < 0 ||
      !Array.isArray(missing) ||
      missing.length > 50 ||
      !missing.every((i) => Number.isInteger(i) && i >= 0 && i < 100)
    )
      return null;
  }
  return { source, readIds: readIds ?? [], notesGap: notesGap ?? null };
}

export async function POST(request) {
  const body = await readJson(request);
  const { sessionId, trigger, sectionId, t } = body ?? {};
  if (typeof sessionId !== "string" || sessionId.length > 100)
    return fail(400, "sessionId is required");
  if (!TRIGGERS.includes(trigger))
    return fail(400, `trigger must be one of ${TRIGGERS.join(", ")}`);
  const isBreak = BREAK_TRIGGERS.includes(trigger);
  if (
    !(isBreak && (sectionId === null || sectionId === undefined)) &&
    (typeof sectionId !== "string" || !SECTION_ID.test(sectionId))
  )
    return fail(400, "sectionId looks wrong");
  if (typeof t !== "number" || !Number.isFinite(t) || t < 0)
    return fail(400, "t must be the time in the session (ms)");
  const extras = readExtras(body);
  if (!extras) return fail(400, "source, readIds or notesGap look wrong");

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
          breakLastT: 1,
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
      lastT: (isBreak ? session.breakLastT : session.lessonLastT) ?? null,
      t,
      trigger,
      sectionId: sectionId ?? null,
      ...extras,
      random,
    });
    if (result.decision === "off" || result.decision === "none")
      return ok(result);

    const shown = result.decision === "show";
    await sessions.updateOne(
      { sessionId },
      {
        $set: {
          [isBreak ? "breakLastT" : "lessonLastT"]: t,
          lessonsUsed: shown ? [...used, ...usedIds(result.item)] : used,
        },
        $inc: { lessonDecisions: 1 },
      },
    );
    const itemIds = itemIdsOf(result.item);
    return ok({
      decision: result.decision,
      lessonId: `L${randomBytes(4).toString("hex")}`,
      probability: result.probability,
      item: shown
        ? publicItem(result.item)
        : {
            id: result.item.id,
            kind: result.item.kind,
            ...(itemIds ? { itemIds } : {}),
          },
    });
  } catch (err) {
    return serverError(err, "POST /api/lessons");
  }
}
