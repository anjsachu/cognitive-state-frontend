// app/api/notes/check/route.js
// POST /api/notes/check — the notes check (step 2b). The browser sends the learner's notes as
// pieces every 30 s while they change (components/study/NotesCheck.js); this places each piece in
// a section of the session's content map, measures how much is copied from the lecture, and for
// the pieces marked "check" asks the AI whether they are correct (see lib/notesCheck.js).
//
// Body:  { sessionId, pieces: [{ id: "p1a2b3c4d", text, check: true|false, typedSectionId }] }
// Reply: { ok, mapped: false }   (the session's lecture has no content map: nothing to compare with)
//        { ok, mapped: true, ai, model,
//          pieces: [{ id, sectionId, match, copiedShare, words, verdict, reason }],
//          coverage: { sections: [...], sectionsCovered, keyIdeas, keyIdeasCovered, unplaced } }
//   verdict (only for pieces marked "check"): correct | partly | wrong | unclear | not_checked,
//   or null = ask again at the next look (the AI didn't answer, or too many notes at once)
//   ai: on | off (switched off in Settings) | test (no AI set up) | limit (the session's AI
//   requests are used up) | error (the AI didn't answer this time)
//
// Nothing is stored here. The browser records the results as notes_check events, the notes'
// text and the reasons only with text consent. Only the number of AI requests is kept with the
// session (notesAiCalls), for the limit.

import { getDb, COLLECTIONS } from "../../../../lib/mongodb.js";
import { AiError, aiStatus } from "../../../../lib/ai.js";
import {
  NOTES_RULES,
  judgeNotes,
  lectureIndex,
  placeNotes,
} from "../../../../lib/notesCheck.js";
import { NOT_CHECKED } from "../../../../lib/notesPieces.js";
import { readJson, ok, fail, serverError } from "../../../../lib/http.js";

const MAX_PIECES = 300;
const MAX_PIECE_CHARS = 3000;
const MAX_TOTAL_CHARS = 150000;
const MAX_PER_MINUTE = 8; // requests per session per minute (normally 2)
const recent = new Map(); // sessionId → times of the requests in the last minute

function allow(sessionId, now) {
  const times = (recent.get(sessionId) ?? []).filter((t) => now - t < 60000);
  if (times.length >= MAX_PER_MINUTE) return false;
  times.push(now);
  recent.set(sessionId, times);
  if (recent.size > 1000) {
    for (const [id, list] of recent)
      if (now - list.at(-1) > 60000) recent.delete(id);
  }
  return true;
}

// Checks what the browser sent → { sessionId, pieces } or { error }
function checkBody(body) {
  if (typeof body?.sessionId !== "string" || body.sessionId.length > 100)
    return { error: "sessionId is required" };
  if (!Array.isArray(body.pieces)) return { error: "pieces must be a list" };
  if (body.pieces.length > MAX_PIECES)
    return { error: `send at most ${MAX_PIECES} pieces` };
  let total = 0;
  const pieces = [];
  for (const p of body.pieces) {
    if (typeof p?.id !== "string" || !/^p[0-9a-f]{8}$/.test(p.id))
      return { error: "every piece needs an id like p1a2b3c4d" };
    if (
      typeof p.text !== "string" ||
      !p.text.trim() ||
      p.text.length > MAX_PIECE_CHARS
    ) {
      return {
        error: `every piece needs a text of at most ${MAX_PIECE_CHARS} characters`,
      };
    }
    total += p.text.length;
    pieces.push({
      id: p.id,
      text: p.text,
      check: p.check === true,
      typedSectionId:
        typeof p.typedSectionId === "string" &&
        /^s\d{1,3}$/.test(p.typedSectionId)
          ? p.typedSectionId
          : null,
      words: p.text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0,
    });
  }
  if (total > MAX_TOTAL_CHARS)
    return { error: "the notes are too long to check" };
  return { sessionId: body.sessionId, pieces };
}

export async function POST(request) {
  const { error, sessionId, pieces } = checkBody(await readJson(request));
  if (error) return fail(400, error);

  try {
    const db = await getDb();
    const sessions = db.collection(COLLECTIONS.sessions);
    const session = await sessions.findOne(
      { sessionId },
      {
        projection: {
          status: 1,
          materialId: 1,
          contentMap: 1,
          conditions: 1,
          notesAiCalls: 1,
        },
      },
    );
    if (!session) return fail(404, "unknown session");
    if (session.status !== "active") return fail(409, "This session has ended");
    if (!allow(sessionId, Date.now()))
      return fail(429, "Too many checks in a short time");

    const map = session.contentMap;
    if (!map?.sections?.length || !session.materialId)
      return ok({ mapped: false });
    const material = await db
      .collection(COLLECTIONS.materials)
      .findOne(
        { materialId: session.materialId },
        { projection: { pages: 1 } },
      );
    if (!material) return ok({ mapped: false });

    const index = lectureIndex(session.materialId, material.pages ?? [], map);
    const { results, coverage } = placeNotes(index, pieces);

    // ----- the AI's verdicts for the pieces asked about -----
    const asked = pieces.filter((p) => p.check);
    const verdicts = new Map(); // id → { verdict, reason } | null (ask again)
    let ai = "on";
    let model = null;
    if (session.conditions?.checkNotes === false) ai = "off";
    else if (!aiStatus().connected) ai = "test";
    else if ((session.notesAiCalls ?? 0) >= NOTES_RULES.maxAiCallsPerSession)
      ai = "limit";

    const placed = new Map(results.map((r) => [r.id, r]));
    const judgeable = asked.filter(
      (p) => placed.get(p.id).sectionId && p.words >= NOTES_RULES.minWords,
    );
    for (const p of asked) {
      if (ai !== "on" || !judgeable.includes(p))
        verdicts.set(p.id, { verdict: NOT_CHECKED, reason: "" });
    }
    if (ai === "on" && judgeable.length) {
      const batch = judgeable.slice(0, NOTES_RULES.maxPiecesPerCall);
      for (const p of judgeable.slice(NOTES_RULES.maxPiecesPerCall))
        verdicts.set(p.id, null); // next time
      try {
        const judged = await judgeNotes(
          index,
          batch.map((p) => ({
            id: p.id,
            text: p.text,
            sectionId: placed.get(p.id).sectionId,
          })),
        );
        for (const [id, v] of judged.verdicts) verdicts.set(id, v);
        model = judged.model;
        await sessions.updateOne({ sessionId }, { $inc: { notesAiCalls: 1 } });
      } catch (err) {
        if (!(err instanceof AiError)) throw err;
        console.warn(`[notes check] ${err.detail}`); // never the notes themselves
        ai = "error";
        for (const p of batch) verdicts.set(p.id, null);
      }
    }
    if (!model)
      model = `${ai === "off" ? "off" : ai === "test" ? "test" : aiStatus().model} (${NOTES_RULES.version})`;

    return ok({
      mapped: true,
      ai,
      model,
      coverage,
      pieces: results.map((r) => {
        if (!verdicts.has(r.id)) return r;
        const v = verdicts.get(r.id);
        return { ...r, verdict: v?.verdict ?? null, reason: v?.reason ?? "" };
      }),
    });
  } catch (err) {
    return serverError(err, "POST /api/notes/check");
  }
}
