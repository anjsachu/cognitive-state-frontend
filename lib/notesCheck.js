// lib/notesCheck.js
// Checks a learner's notes against the lecture, on the server (step 2b; the browser side is
// components/study/NotesCheck.js). For every piece of the notes (lib/notesPieces.js):
//   where it belongs   the section of the content map it is about, or none
//   copied             how much of it is word for word from the lecture
//   correct?           for new pieces: the AI compares the piece with its section's text only and
//                      answers correct, partly, wrong or unclear, with a short reason
// and for the notes as a whole: which sections they cover and how many key ideas they mention.
// A piece whose words don't show its section (in another language, in the learner's own words) is
// judged against the section that was on screen when it was typed (placedBy "screen"); it doesn't
// count for the sections and key ideas covered, which go by the words only.
//
// What the AI receives: the instructions (lib/notesCheck.json), and for each new piece of the
// notes the text of its section. No participant code, no session id, nothing else.
// Without a real AI (test mode), or with the check switched off in Researcher tools → Settings,
// the pieces are still placed and checked for copying; their verdict is "not_checked".

import rules from "./notesCheck.json";
import { numberedLines } from "./contentMap.js";
import { complete } from "./ai.js";
import {
  NOT_CHECKED,
  copiedShareOf,
  coverageOf,
  makeIndex,
  notesPrompt,
  placePiece,
  readVerdicts,
} from "./notesPieces.js";

export const NOTES_VERSION = rules.version;
export const NOTES_RULES = rules;
const INSTRUCTIONS = rules.instructions.join("\n");
const MAX_TOKENS = rules.maxTokens ?? 4000;

// ---------------------------------------------------------------- the lecture's sections

// Running text from lines; a word split at the end of a line ("multi-" + "modal") is joined
function joinLines(texts) {
  let text = "";
  for (const line of texts) {
    if (text.endsWith("-") && /^\p{Ll}/u.test(line))
      text = text.slice(0, -1) + line;
    else text += (text ? " " : "") + line;
  }
  return text;
}

/**
 * The text of each section of a content map: the lecture's lines from where the section starts
 * to where the next one starts (positions as page and y, see lib/contentMap.js).
 */
export function sectionTexts(pages, sections) {
  const lines = numberedLines(pages);
  const pos = ({ page, y }) => page - 1 + y;
  return sections.map((section) => {
    const from = pos(section.start) - 1e-6;
    const to = pos(section.end) - 1e-6;
    return joinLines(
      lines
        .filter((line) => pos(line) >= from && pos(line) < to)
        .map((line) => line.text),
    );
  });
}

// Made once per lecture and map version, then kept (the server compares every 30 s per session)
const cache =
  globalThis.__notesIndexCache ?? (globalThis.__notesIndexCache = new Map());

export function lectureIndex(materialId, pages, contentMap) {
  const key = `${materialId}|${contentMap.version}`;
  if (cache.has(key)) return cache.get(key);
  const texts = sectionTexts(pages, contentMap.sections);
  const sections = contentMap.sections.map((s, i) => ({
    id: s.id,
    number: i + 1,
    title: s.title,
    text: texts[i],
    keyIdeas: s.keyIdeas ?? [],
  }));
  const index = {
    ...makeIndex(sections, rules),
    texts: new Map(sections.map((s) => [s.id, s.text])),
  };
  cache.set(key, index);
  if (cache.size > 50) cache.delete(cache.keys().next().value);
  return index;
}

// ---------------------------------------------------------------- placing and copying

/**
 * @param pieces [{ id, text, words, typedSectionId }]
 * @returns { results: [{ id, sectionId, match, placedBy, copiedShare, words }], coverage }
 */
export function placeNotes(index, pieces) {
  const results = pieces.map((p) => ({
    id: p.id,
    ...placePiece(index, p.text, p.typedSectionId ?? null, rules),
    copiedShare: copiedShareOf(index, p.text),
    words: p.words,
  }));
  const coverage = coverageOf(
    index,
    results.map((r, i) => ({
      sectionId: r.placedBy === "words" ? r.sectionId : null,
      text: pieces[i].text,
      words: r.words,
    })),
    rules,
  );
  return { results, coverage };
}

// ---------------------------------------------------------------- the AI's verdicts

/**
 * Asks the AI about pieces that have a section.
 * @param pieces [{ id, text, sectionId }]  at most maxPiecesPerCall
 * @param other   { instructions, version, reasoningEffort }: other rules or another effort to try
 *                (only the re-check tool, app/api/admin/notes-recheck; the notes check uses lib/notesCheck.json)
 * @returns { verdicts: Map id → { verdict, reason, check }, model, usage }   throws AiError when the AI fails
 */
export async function judgeNotes(
  index,
  pieces,
  {
    instructions = INSTRUCTIONS,
    version = NOTES_VERSION,
    reasoningEffort = rules.reasoningEffort ?? null,
  } = {},
) {
  const groups = [];
  const keyOf = new Map();
  pieces.forEach((piece, i) => {
    const key = `n${i + 1}`;
    keyOf.set(key, piece.id);
    let group = groups.find((g) => g.id === piece.sectionId);
    if (!group) {
      const section = index.sections.find((s) => s.id === piece.sectionId);
      group = {
        id: piece.sectionId,
        number: section.number,
        title: section.title,
        text: index.texts.get(piece.sectionId) ?? "",
        notes: [],
      };
      groups.push(group);
    }
    group.notes.push({ key, text: piece.text });
  });

  const reply = await complete(
    [
      { role: "system", content: instructions },
      { role: "user", content: notesPrompt(groups, rules.sectionChars) },
    ],
    { temperature: 0, maxTokens: MAX_TOKENS, reasoningEffort },
  );
  const found = readVerdicts(reply.text, [...keyOf.keys()]);
  const verdicts = new Map();
  for (const [key, id] of keyOf) {
    // a piece the AI left out isn't asked again: it counts as not checked
    verdicts.set(
      id,
      found.get(key) ?? { verdict: NOT_CHECKED, reason: "", check: "" },
    );
  }
  return { verdicts, model: `${reply.model} (${version})`, usage: reply.usage };
}
