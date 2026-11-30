// app/api/ai/ask/route.js
// POST /api/ai/ask — the AI box sends a question, gets an answer back.
//
// Body:  { sessionId, question, page }
// Reply: { ok, answer, model }
//
// The question is NOT saved here. The browser records it as an "ai_question" event,
// so its text is stored only if the learner agreed to text storage.

import { getDb, COLLECTIONS } from "../../../../lib/mongodb.js";
import { answerQuestion, MAX_QUESTION_LENGTH } from "../../../../lib/ai.js";
import { readJson, ok, fail, serverError } from "../../../../lib/http.js";

export async function POST(request) {
  const body = await readJson(request);
  const sessionId = body?.sessionId;
  const question =
    typeof body?.question === "string" ? body.question.trim() : "";
  const page = Number.isInteger(body?.page) && body.page > 0 ? body.page : null;

  if (typeof sessionId !== "string" || sessionId.length > 100)
    return fail(400, "sessionId is required");
  if (!question) return fail(400, "Type a question first");
  if (question.length > MAX_QUESTION_LENGTH) {
    return fail(
      400,
      `Questions can be at most ${MAX_QUESTION_LENGTH} characters`,
    );
  }

  try {
    const db = await getDb();
    const session = await db
      .collection(COLLECTIONS.sessions)
      .findOne({ sessionId }, { projection: { status: 1, materialId: 1 } });
    if (!session) return fail(404, "unknown session");
    if (session.status !== "active") return fail(409, "This session has ended");

    const { answer, model } = await answerQuestion({
      question,
      materialId: session.materialId ?? null,
      page,
    });
    return ok({ answer, model });
  } catch (err) {
    return serverError(err, "POST /api/ai/ask");
  }
}
