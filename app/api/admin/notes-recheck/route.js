// app/api/admin/notes-recheck/route.js
// Researcher only (needs ADMIN_TOKEN). A tool for trying the notes check's rules: it places and
// judges notes that were already checked again, exactly as the notes check would (lib/notesCheck.js),
// with the current rules (lib/notesCheck.json) or with other rules or another reasoning effort sent
// along, and returns the verdicts. Used by simulator/recheck-notes.mjs, so different rules can be
// compared on the same notes. Nothing is stored, and it doesn't count towards the session's AI requests.
// Only for simulated learners' sessions (P800-P899). It uses the site's AI (AI_ settings).
//
//   POST /api/admin/notes-recheck
//   { sessionId, notes: [{ id, text, typedSectionId }], rules?: { version, instructions: [...] }, effort? }
//   → { model, version, usage, notes: [{ id, sectionId, placedBy, match, verdict, reason, check, quoteFound }] }
//   effort: none, minimal, low, medium or high instead of reasoningEffort in lib/notesCheck.json
//   usage: { requests, promptTokens, completionTokens, reasoningTokens } (when the AI service says)
//   check: the AI's comparison before its verdict (notes-4 and later)
//   quoteFound (partly and wrong only): the reason quotes words that are in the section's text

import { requireAdmin } from "../../../../lib/adminAuth.js";
import { getDb, COLLECTIONS } from "../../../../lib/mongodb.js";
import { AiError, aiStatus } from "../../../../lib/ai.js";
import {
  NOTES_RULES,
  NOTES_VERSION,
  judgeNotes,
  lectureIndex,
  placeNotes,
} from "../../../../lib/notesCheck.js";
import { NOT_CHECKED, wordsOf } from "../../../../lib/notesPieces.js";
import { readJson, ok, fail, serverError } from "../../../../lib/http.js";

const MAX_NOTES = 60;
const MAX_NOTE_CHARS = 3000;
const MAX_RULES_CHARS = 20000;
const EFFORTS = ["none", "minimal", "low", "medium", "high"];

// Does the reason quote words of the text? ("..." “...” „...“ «...» or '...'; a quote cut with … counts in parts)
function quoteFound(reason, text) {
  const quotes = [
    ...String(reason ?? "").matchAll(/["“„«]([^"“”„«»]{3,})["”“»]/g),
    ...String(reason ?? "").matchAll(
      /(?:^|[\s(:])'([^']{3,}?)'(?=$|[\s.,;:)!?])/g,
    ),
  ]
    .flatMap((m) => m[1].split(/…|\.\.\./))
    .map((part) => wordsOf(part))
    .filter((words) => words.length >= 2);
  if (!quotes.length) return false;
  const haystack = ` ${wordsOf(text).join(" ")} `;
  return quotes.some((words) => haystack.includes(` ${words.join(" ")} `));
}

function checkBody(body) {
  if (typeof body?.sessionId !== "string" || body.sessionId.length > 100)
    return { error: "sessionId is required" };
  if (!Array.isArray(body.notes) || !body.notes.length)
    return { error: "notes must be a list" };
  if (body.notes.length > MAX_NOTES)
    return { error: `send at most ${MAX_NOTES} notes at a time` };
  const notes = [];
  for (const n of body.notes) {
    if (typeof n?.id !== "string" || !n.id || n.id.length > 40)
      return { error: "every note needs an id" };
    if (
      typeof n.text !== "string" ||
      !n.text.trim() ||
      n.text.length > MAX_NOTE_CHARS
    ) {
      return {
        error: `every note needs a text of at most ${MAX_NOTE_CHARS} characters`,
      };
    }
    notes.push({
      id: n.id,
      text: n.text,
      typedSectionId:
        typeof n.typedSectionId === "string" &&
        /^s\d{1,3}$/.test(n.typedSectionId)
          ? n.typedSectionId
          : null,
      words: wordsOf(n.text).length,
    });
  }
  let rules = null;
  if (body.rules !== undefined && body.rules !== null) {
    const r = body.rules;
    if (
      typeof r.version !== "string" ||
      !r.version.trim() ||
      r.version.length > 40
    )
      return { error: "rules.version is required" };
    if (
      !Array.isArray(r.instructions) ||
      !r.instructions.every((line) => typeof line === "string")
    ) {
      return { error: "rules.instructions must be a list of lines" };
    }
    const instructions = r.instructions.join("\n");
    if (!instructions.trim() || instructions.length > MAX_RULES_CHARS)
      return { error: "rules.instructions is empty or too long" };
    rules = { version: r.version.trim(), instructions };
  }
  let effort = null;
  if (body.effort !== undefined && body.effort !== null) {
    if (!EFFORTS.includes(body.effort))
      return { error: `effort must be one of ${EFFORTS.join(", ")}` };
    effort = body.effort;
  }
  return { sessionId: body.sessionId, notes, rules, effort };
}

export async function POST(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const { error, sessionId, notes, rules, effort } = checkBody(
    await readJson(request),
  );
  if (error) return fail(400, error);

  try {
    if (!aiStatus().connected)
      return fail(
        409,
        "No AI is set up (test mode): the rules can't be tried without one.",
      );
    const db = await getDb();
    const session = await db
      .collection(COLLECTIONS.sessions)
      .findOne(
        { sessionId },
        { projection: { participantCode: 1, materialId: 1, contentMap: 1 } },
      );
    if (!session) return fail(404, "unknown session");
    const n = Number(String(session.participantCode ?? "").slice(1));
    if (!(n >= 800 && n <= 899))
      return fail(403, "Only for simulated learners' sessions (P800-P899).");
    const map = session.contentMap;
    if (!map?.sections?.length || !session.materialId)
      return fail(409, "This session's lecture has no content map.");
    const material = await db
      .collection(COLLECTIONS.materials)
      .findOne(
        { materialId: session.materialId },
        { projection: { pages: 1 } },
      );
    if (!material)
      return fail(409, "This session's lecture is not in the database.");

    const index = lectureIndex(session.materialId, material.pages ?? [], map);
    const { results } = placeNotes(index, notes);
    const placed = new Map(results.map((r) => [r.id, r]));
    const judgeable = notes.filter(
      (p) => placed.get(p.id).sectionId && p.words >= NOTES_RULES.minWords,
    );
    const version = rules?.version ?? NOTES_VERSION;
    const verdicts = new Map();
    const usage = {
      requests: 0,
      promptTokens: 0,
      completionTokens: 0,
      reasoningTokens: 0,
    };
    const other = {
      ...(rules ?? {}),
      ...(effort ? { reasoningEffort: effort } : {}),
    };
    let model = `${aiStatus().model} (${version})`;
    for (let i = 0; i < judgeable.length; i += NOTES_RULES.maxPiecesPerCall) {
      const batch = judgeable.slice(i, i + NOTES_RULES.maxPiecesPerCall);
      const judged = await judgeNotes(
        index,
        batch.map((p) => ({
          id: p.id,
          text: p.text,
          sectionId: placed.get(p.id).sectionId,
        })),
        other,
      );
      for (const [id, v] of judged.verdicts) verdicts.set(id, v);
      model = judged.model;
      usage.requests += 1;
      for (const k of ["promptTokens", "completionTokens", "reasoningTokens"])
        usage[k] += judged.usage?.[k] ?? 0;
    }

    return ok({
      model,
      version,
      usage,
      notes: results.map((r) => {
        const v = verdicts.get(r.id) ?? {
          verdict: NOT_CHECKED,
          reason: "",
          check: "",
        };
        const flagged = v.verdict === "partly" || v.verdict === "wrong";
        return {
          id: r.id,
          sectionId: r.sectionId,
          placedBy: r.placedBy,
          match: r.match,
          verdict: v.verdict,
          reason: v.reason,
          check: v.check ?? "",
          quoteFound: flagged
            ? quoteFound(v.reason, index.texts.get(r.sectionId) ?? "")
            : null,
        };
      }),
    });
  } catch (err) {
    if (err instanceof AiError) return fail(502, err.detail);
    return serverError(err, "POST /api/admin/notes-recheck");
  }
}
