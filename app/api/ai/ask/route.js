// app/api/ai/ask/route.js
// POST /api/ai/ask — the AI box sends a question, gets an answer back.
//
// Body:  { sessionId, question, page, history }
//          history: the last few messages of this session, [{ role: "you" | "ai", text }]
// Reply: { ok, answer, model }
//
// The question is NOT saved here. The browser records it as an "ai_question" event,
// so its text is stored only if the learner agreed to text storage.
// Nothing about the learner is sent to the AI service (see lib/ai.js).

import { getDb, COLLECTIONS } from "../../../../lib/mongodb.js";
import {
  answerQuestion,
  AiError,
  MAX_QUESTION_LENGTH,
  MAX_HISTORY_MESSAGES,
} from "../../../../lib/ai.js";
import { readJson, ok, fail, serverError } from "../../../../lib/http.js";

const MAX_HISTORY_TEXT = 4000;
const MAX_PER_MINUTE = 10; // questions per session per minute (protects the AI service's limits)
const recent = new Map(); // sessionId → times of the questions in the last minute

// true if this session may ask now (and counts the question)
function allowQuestion(sessionId, now) {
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

// Keeps only well-formed messages, cut to a sensible size
function cleanHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter(
      (m) =>
        (m?.role === "you" || m?.role === "ai") &&
        typeof m.text === "string" &&
        m.text.trim(),
    )
    .slice(-MAX_HISTORY_MESSAGES)
    .map((m) => ({ role: m.role, text: m.text.slice(0, MAX_HISTORY_TEXT) }));
}

export async function POST(request) {
  const body = await readJson(request);
  const sessionId = body?.sessionId;
  const question =
    typeof body?.question === "string" ? body.question.trim() : "";
  const page = Number.isInteger(body?.page) && body.page > 0 ? body.page : null;
  const history = cleanHistory(body?.history);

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

    if (!allowQuestion(sessionId, Date.now())) {
      return fail(
        429,
        "That was a lot of questions in a short time. Please wait a moment.",
      );
    }
    const { answer, model } = await answerQuestion({
      question,
      history,
      materialId: session.materialId ?? null,
      page,
    });
    return ok({ answer, model });
  } catch (err) {
    if (err instanceof AiError) {
      console.warn(`[ai] ${err.detail}`); // never the question itself
      return fail(err.status, err.message);
    }
    return serverError(err, "POST /api/ai/ask");
  }
}
