// app/api/quiz/route.js
// The knowledge test of a running session: before reading (pre) and after it (post).
// The session's own copy of the test is used (made when it started, see app/api/sessions/route.js).
//
//   GET  /api/quiz?sessionId=...  → { quiz: { version, questions without the right answers } | null,
//                                      done: { pre, post } }
//   POST /api/quiz  { sessionId, phase: "pre" | "post", version, answers: { "1": 0, "2": "dk", ... }, ms }
//                   or { sessionId, phase, version, skipped: true }
//                 → { result: { phase, version, score, total, dontKnow, answers, skipped } }
//
// The server scores the answers, so the right answers never reach the browser. The result is
// saved with the session (quizPre, quizPost); the browser records it as a "quiz" event too.
// Sending the same phase again returns the saved result (alreadyDone), so a retry is harmless.

import { connection } from "next/server";
import { getDb, COLLECTIONS } from "../../../lib/mongodb.js";
import { publicQuiz, scoreQuiz, PHASES } from "../../../lib/quiz.js";
import { readJson, ok, fail, serverError } from "../../../lib/http.js";

const FIELD = { pre: "quizPre", post: "quizPost" };
const PROJECTION = { status: 1, quiz: 1, quizPre: 1, quizPost: 1 };

async function findSession(sessionId) {
  const db = await getDb();
  return db
    .collection(COLLECTIONS.sessions)
    .findOne({ sessionId }, { projection: PROJECTION });
}

export async function GET(request) {
  await connection();
  const sessionId = new URL(request.url).searchParams.get("sessionId");
  if (!sessionId || sessionId.length > 100)
    return fail(400, "sessionId is required");

  try {
    const session = await findSession(sessionId);
    if (!session) return fail(404, "unknown session");
    if (session.status !== "active") return fail(409, "This session has ended");
    return ok({
      quiz: publicQuiz(session.quiz),
      done: { pre: Boolean(session.quizPre), post: Boolean(session.quizPost) },
    });
  } catch (err) {
    return serverError(err, "GET /api/quiz");
  }
}

export async function POST(request) {
  const body = await readJson(request);
  const sessionId = body?.sessionId;
  const phase = body?.phase;
  if (typeof sessionId !== "string" || sessionId.length > 100)
    return fail(400, "sessionId is required");
  if (!PHASES.includes(phase))
    return fail(400, `phase must be one of ${PHASES.join(", ")}`);

  try {
    const session = await findSession(sessionId);
    if (!session) return fail(404, "unknown session");
    if (session.status !== "active") return fail(409, "This session has ended");
    if (!session.quiz?.questions?.length)
      return fail(409, "This session has no knowledge test");
    if (body.version !== session.quiz.version)
      return fail(409, "This is not the session's version of the test");

    const saved = session[FIELD[phase]];
    if (saved) return ok({ result: { phase, ...saved }, alreadyDone: true });

    const ms =
      typeof body.ms === "number" && Number.isFinite(body.ms) && body.ms >= 0
        ? Math.round(body.ms)
        : null;
    let result;
    if (body.skipped === true) {
      result = {
        version: session.quiz.version,
        skipped: true,
        total: session.quiz.questions.length,
        ms,
      };
    } else {
      const scored = scoreQuiz(session.quiz, body.answers);
      if (scored.error)
        return fail(400, `Please answer every question (${scored.error})`);
      result = {
        version: session.quiz.version,
        skipped: false,
        ...scored.result,
        ms,
      };
    }
    result.at = new Date();

    const db = await getDb();
    await db
      .collection(COLLECTIONS.sessions)
      .updateOne({ sessionId }, { $set: { [FIELD[phase]]: result } });
    return ok({ result: { phase, ...result } });
  } catch (err) {
    return serverError(err, "POST /api/quiz");
  }
}
