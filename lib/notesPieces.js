// lib/notesPieces.js
// The text work of the notes check (step 2b), the same in the browser and on the server.
// It imports nothing, so both can use it; the rules (lib/notesCheck.json) are passed in.
//
//   splitPieces(text, rules)       the notes → pieces: one per line, long lines in parts of whole
//                                  sentences, lines under minWords words left out; each piece has an
//                                  id made from its text ("p" + 8 hex), so the same text keeps its id
//   makeIndex(sections, rules)     the lecture's sections ({ id, number, title, text, keyIdeas }) →
//                                  what the pieces are compared with
//   placePiece(index, text, ...)   the section a piece is about: the one whose words it shares most
//                                  (word stems weighted by how special they are to a section), or
//                                  none when it shares too few words with every section (BM25: the
//                                  usual way to score a short text against longer ones); with
//                                  screenFallback, then the section on screen when it was typed
//   copiedShareOf(index, text)     how much of a piece is word for word from the lecture: the share
//                                  of its words inside runs of copyRun words that are also in it
//   coverageOf(index, placed, ...) per section: how many pieces, and how many of its key ideas the
//                                  notes about it mention
//   notesPrompt / readVerdicts     what the AI gets for the correctness check, and its reply → verdicts

export const VERDICTS = ["correct", "partly", "wrong", "unclear"];
export const NOT_CHECKED = "not_checked";

// ---------------------------------------------------------------- words

// Lower case words of letters and digits, accents removed: "Müller's" → ["muller", "s"]
export function wordsOf(text) {
  return (
    String(text ?? "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

// Common words that say nothing about the topic (English and German)
const STOPWORDS = new Set(
  (
    "the and are for from has have had was were been being but not you your our their them they this that these " +
    "those with into than then there here what when where which while who whom why how will would could should can " +
    "may might must also about after again all any because before between both each few just like many much only " +
    "other over same some still such through under until very via whether yet its it's his her she him one two use " +
    "used using does did doing done get gets got more most less least own too off out per new way ways " +
    "der die das und ist sind ein eine einen einem einer nicht mit von den dem des auf fur als auch sie wir ich " +
    "oder aber wie was wenn dass bei nach aus durch uber zum zur sich noch nur schon sehr kann konnen wird werden"
  ).split(" "),
);

// A crude stem: the first 6 letters ("learning", "learner" → "learni" / "learne"; "detection",
// "detected" → "detect"). Works for any language without a dictionary.
export const stem = (word) => word.slice(0, 6);

// The stems of the words that carry meaning (3 letters or more, not a common word)
export function stemsOf(text) {
  return wordsOf(text)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
    .map(stem);
}

function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

const round = (n, digits) => Math.round(n * 10 ** digits) / 10 ** digits;

// ---------------------------------------------------------------- the notes → pieces

const BULLET = /^\s*(?:[-*•–·>]+|\d{1,2}[.)]|[a-z][.)])\s+/i;

export const pieceId = (text) => `p${hash(text).toString(16).padStart(8, "0")}`;

function partsOf(line, maxWords) {
  if (wordsOf(line).length <= maxWords * 1.5) return [line];
  const parts = [];
  let current = "";
  for (const sentence of line.split(/(?<=[.!?;])\s+/)) {
    const joined = current ? `${current} ${sentence}` : sentence;
    if (current && wordsOf(joined).length > maxWords) {
      parts.push(current);
      current = sentence;
    } else current = joined;
  }
  if (current) parts.push(current);
  return parts;
}

/** The notes → [{ id, text, words }], in the order they are written, each text only once. */
export function splitPieces(text, { minWords = 4, maxPieceWords = 40 } = {}) {
  const pieces = [];
  const seen = new Set();
  for (const rawLine of String(text ?? "").split(/\r?\n/)) {
    const line = rawLine.replace(/\s+/g, " ").replace(BULLET, "").trim();
    if (!line) continue;
    for (const part of partsOf(line, maxPieceWords)) {
      const words = wordsOf(part).length;
      if (words < minWords) continue;
      const id = pieceId(part);
      if (seen.has(id)) continue;
      seen.add(id);
      pieces.push({ id, text: part, words });
    }
  }
  return pieces;
}

// ---------------------------------------------------------------- the lecture → index

function counts(list) {
  const map = new Map();
  for (const item of list) map.set(item, (map.get(item) ?? 0) + 1);
  return map;
}

// BM25, the usual way search engines score a short query against texts of different lengths
const K1 = 1.2; // how fast more mentions of a word stop adding
const B = 0.75; // how much a long section is evened out

/**
 * @param sections [{ id, number, title, text, keyIdeas: ["..."] }] in reading order
 */
export function makeIndex(sections, { copyRun = 5 } = {}) {
  const stemCounts = sections.map((s) =>
    counts(stemsOf(`${s.title} ${s.text}`)),
  );
  const lengths = stemCounts.map((c) =>
    [...c.values()].reduce((a, b) => a + b, 0),
  );
  const averageLength =
    lengths.reduce((a, b) => a + b, 0) / Math.max(1, lengths.length);
  const df = new Map();
  for (const c of stemCounts)
    for (const s of c.keys()) df.set(s, (df.get(s) ?? 0) + 1);
  const n = sections.length;
  // how special a word is: high when only a few sections have it (also for words no section has)
  const idf = (s) =>
    Math.log(1 + (n - (df.get(s) ?? 0) + 0.5) / ((df.get(s) ?? 0) + 0.5));

  const lectureWords = sections.flatMap((s) => wordsOf(s.text));
  const runs = new Set();
  for (let i = 0; i + copyRun <= lectureWords.length; i++)
    runs.add(lectureWords.slice(i, i + copyRun).join(" "));

  return {
    idf,
    copyRun,
    runs,
    lectureText: ` ${lectureWords.join(" ")} `,
    sections: sections.map((s, i) => {
      // each key idea's words (ideas without any are left out), and its position in the content map
      const ideas = (s.keyIdeas ?? [])
        .map((idea, position) => ({
          position,
          stems: [...new Set(stemsOf(idea))],
        }))
        .filter((idea) => idea.stems.length > 0);
      return {
        id: s.id,
        number: s.number ?? i + 1,
        title: s.title,
        stems: stemCounts[i],
        lengthFactor: K1 * (1 - B + (B * lengths[i]) / (averageLength || 1)),
        keyIdeas: ideas.map((idea) => idea.stems),
        keyIdeaIndex: ideas.map((idea) => idea.position),
      };
    }),
  };
}

// ---------------------------------------------------------------- one piece

// How much of the piece's words (each weighted by how special it is) the section has, 0 to 1:
// a word once in a section of usual length counts fully, more mentions a little more, a long
// section a little less. Words the lecture doesn't have count only in the total.
function scoreOf(index, stems, section) {
  let found = 0;
  let total = 0;
  for (const s of stems) {
    const weight = index.idf(s);
    total += weight;
    const tf = section.stems.get(s) ?? 0;
    if (tf) found += (weight * tf * (K1 + 1)) / (tf + section.lengthFactor);
  }
  return total ? Math.min(1, found / total) : 0;
}

/**
 * The section a piece is about. When the section the learner was reading while typing it is
 * nearly as close as the best (90 % or more), that one is taken.
 * When the piece shares too few words with every section (below minMatch: notes in another
 * language than the slides, in the learner's own words, or not about the lecture at all) and
 * screenFallback is on, the section on screen when it was typed is taken (placedBy "screen"):
 * the AI then judges it against that section, and says "unclear" if it isn't about it.
 * @returns { sectionId | null, match, placedBy: "words" | "screen" | null } match: 0 to 1
 */
export function placePiece(
  index,
  text,
  typedSectionId = null,
  { minMatch = 0.3, screenFallback = false } = {},
) {
  const stems = [...new Set(stemsOf(text))];
  if (stems.length === 0 || index.sections.length === 0)
    return { sectionId: null, match: 0, placedBy: null };
  const scores = index.sections.map((s) => ({
    id: s.id,
    score: scoreOf(index, stems, s),
  }));
  let best = scores.reduce((a, b) => (b.score > a.score ? b : a));
  const typed = scores.find((s) => s.id === typedSectionId);
  if (typed && typed.score >= best.score * 0.9) best = typed;
  const match = round(best.score, 3);
  if (best.score >= minMatch)
    return { sectionId: best.id, match, placedBy: "words" };
  if (screenFallback && typed)
    return { sectionId: typed.id, match, placedBy: "screen" };
  return { sectionId: null, match, placedBy: null };
}

/** The share of the piece's words inside runs of copyRun words that are also in the lecture (0 to 1). */
export function copiedShareOf(index, text) {
  const words = wordsOf(text);
  const k = index.copyRun;
  if (words.length === 0) return 0;
  if (words.length < k)
    return index.lectureText.includes(` ${words.join(" ")} `) ? 1 : 0;
  const covered = new Array(words.length).fill(false);
  for (let i = 0; i + k <= words.length; i++) {
    if (index.runs.has(words.slice(i, i + k).join(" ")))
      covered.fill(true, i, i + k);
  }
  return round(covered.filter(Boolean).length / words.length, 2);
}

// ---------------------------------------------------------------- all notes

/**
 * @param placed [{ sectionId | null, text, words }]: the notes as they are now, placed
 * @returns { sections: [{ id, number, title, pieces, words, keyIdeas, keyIdeasCovered, missingIdeas }],
 *            sectionsCovered, keyIdeas, keyIdeasCovered, unplaced }
 *   missingIdeas: the positions (in the content map's keyIdeas) of the key ideas the notes don't mention
 */
export function coverageOf(index, placed, { keyIdeaShare = 0.5 } = {}) {
  const bySection = new Map();
  for (const piece of placed) {
    if (!piece.sectionId) continue;
    const got = bySection.get(piece.sectionId) ?? {
      pieces: 0,
      words: 0,
      stems: new Set(),
    };
    got.pieces += 1;
    got.words += piece.words ?? wordsOf(piece.text).length;
    for (const s of stemsOf(piece.text)) got.stems.add(s);
    bySection.set(piece.sectionId, got);
  }
  const sections = index.sections.map((s) => {
    const got = bySection.get(s.id);
    const hits = s.keyIdeas.map(
      (stems) =>
        Boolean(got) &&
        stems.filter((x) => got.stems.has(x)).length / stems.length >=
          keyIdeaShare,
    );
    return {
      id: s.id,
      number: s.number,
      title: s.title,
      pieces: got?.pieces ?? 0,
      words: got?.words ?? 0,
      keyIdeas: s.keyIdeas.length,
      keyIdeasCovered: hits.filter(Boolean).length,
      missingIdeas: s.keyIdeaIndex.filter((_, i) => !hits[i]),
    };
  });
  return {
    sections,
    sectionsCovered: sections.filter((s) => s.pieces > 0).length,
    keyIdeas: sections.reduce((sum, s) => sum + s.keyIdeas, 0),
    keyIdeasCovered: sections.reduce((sum, s) => sum + s.keyIdeasCovered, 0),
    unplaced: placed.filter((p) => !p.sectionId).length,
  };
}

// ---------------------------------------------------------------- the AI's part

/**
 * What the AI gets: each section's text with the notes about it, the notes numbered n1, n2, ...
 * @param groups [{ title, number, text, notes: [{ key: "n1", text }] }]
 */
export function notesPrompt(groups, sectionChars = 4000) {
  return groups
    .map((g) => {
      const text =
        g.text.length > sectionChars
          ? `${g.text.slice(0, sectionChars)} …`
          : g.text;
      const notes = g.notes
        .map((note) => `${note.key}: ${note.text}`)
        .join("\n");
      return `Section: "${g.number}. ${g.title}"\nText:\n${text}\n\nNotes about this section:\n${notes}`;
    })
    .join("\n\n---\n\n");
}

/** The AI's reply → Map key ("n1") → { verdict, reason, check }, only for the keys asked about. */
export function readVerdicts(reply, keys) {
  const text = String(reply ?? "").replace(/<think>[\s\S]*?<\/think>/g, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  let parsed = null;
  if (start >= 0 && end > start) {
    try {
      parsed = JSON.parse(text.slice(start, end + 1));
    } catch {
      parsed = null;
    }
  }
  const found = new Map();
  for (const item of Array.isArray(parsed?.notes) ? parsed.notes : []) {
    const key = String(item?.id ?? "").trim();
    const verdict = String(item?.verdict ?? "")
      .trim()
      .toLowerCase();
    if (!keys.includes(key) || !VERDICTS.includes(verdict) || found.has(key))
      continue;
    const reason =
      typeof item.reason === "string"
        ? item.reason.replace(/\s+/g, " ").trim().slice(0, 300)
        : "";
    // check (notes-4): the AI's comparison before its verdict; only the re-check tool shows it, it isn't stored
    const check =
      typeof item.check === "string"
        ? item.check.replace(/\s+/g, " ").trim().slice(0, 300)
        : "";
    found.set(key, {
      verdict,
      reason: verdict === "partly" || verdict === "wrong" ? reason : "",
      check,
    });
  }
  return found;
}
