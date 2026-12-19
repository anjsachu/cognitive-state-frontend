// app/api/ai/label/route.js
// POST /api/ai/label — the AI box sends each question here as well (alongside /api/ai/ask), to get
// the AI's labels for the live state: engagement, boredom, confusion, frustration (0-3), the emotion,
// the kind of question and the level of thinking (see lib/questionLabel.js).
//
// Body:  { sessionId, question, previous }   previous: the learner's previous question, or null
// Reply: { ok, labels: { engagement, boredom, confusion, frustration, emotion, kind, bloom }, model }
//
// Nothing is saved here and nothing about the learner goes to the AI service. The browser
// records the labels as model_state events (source "text"), never the question unless the
// learner agreed to text storage.

import { getDb, COLLECTIONS } from "../../../../lib/mongodb.js";
import { AiError, MAX_QUESTION_LENGTH } from "../../../../lib/ai.js";
import { labelQuestion } from "../../../../lib/questionLabel.js";
import { readJson, ok, fail, serverError } from "../../../../lib/http.js";

const MAX_PER_MINUTE = 10; // labels per session per minute, like the questions
const recent = new Map(); // sessionId → times of the labels in the last minute

function allowLabel(sessionId, now) {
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

export async function POST(request) {
  const body = await readJson(request);
  const sessionId = body?.sessionId;
  const question =
    typeof body?.question === "string" ? body.question.trim() : "";
  const previous =
    typeof body?.previous === "string" && body.previous.trim()
      ? body.previous.trim()
      : null;

  if (typeof sessionId !== "string" || sessionId.length > 100)
    return fail(400, "sessionId is required");
  if (!question) return fail(400, "question is required");
  if (
    question.length > MAX_QUESTION_LENGTH ||
    (previous && previous.length > MAX_QUESTION_LENGTH)
  ) {
    return fail(
      400,
      `Questions can be at most ${MAX_QUESTION_LENGTH} characters`,
    );
  }

  try {
    const db = await getDb();
    const session = await db
      .collection(COLLECTIONS.sessions)
      .findOne({ sessionId }, { projection: { status: 1 } });
    if (!session) return fail(404, "unknown session");
    if (session.status !== "active") return fail(409, "This session has ended");
    if (!allowLabel(sessionId, Date.now()))
      return fail(429, "Too many questions in a short time");

    const { labels, model } = await labelQuestion({ question, previous });
    return ok({ labels, model });
  } catch (err) {
    if (err instanceof AiError) {
      console.warn(`[ai label] ${err.detail}`); // never the question itself
      return fail(err.status, err.message);
    }
    return serverError(err, "POST /api/ai/label");
  }
}
