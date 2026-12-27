export const VERDICTS = ["correct", "partly", "wrong", "unclear"];
export const NOT_CHECKED = "not_checked";

export function wordsOf(text) {
  return (
    String(text ?? "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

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

export const stem = (word) => word.slice(0, 6);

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

function counts(list) {
  const map = new Map();
  for (const item of list) map.set(item, (map.get(item) ?? 0) + 1);
  return map;
}

const K1 = 1.2;
const B = 0.75;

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
