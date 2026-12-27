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

function joinLines(texts) {
  let text = "";
  for (const line of texts) {
    if (text.endsWith("-") && /^\p{Ll}/u.test(line))
      text = text.slice(0, -1) + line;
    else text += (text ? " " : "") + line;
  }
  return text;
}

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
    verdicts.set(
      id,
      found.get(key) ?? { verdict: NOT_CHECKED, reason: "", check: "" },
    );
  }
  return { verdicts, model: `${reply.model} (${version})`, usage: reply.usage };
}
