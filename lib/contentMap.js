// lib/contentMap.js
// The content map of a lecture: its sections by topic, where each starts and ends in the PDF, the
// key ideas of each, and an item bank per section for short learning activities (micro-lessons):
// check questions, flashcards, a simpler explanation and, where it fits, a worked example.
// The before-and-after quiz is made from it too (one check question per section, up to 10);
// those questions are kept out of the micro-lessons, so they can't teach the quiz's answers.
//
// Made once, when a researcher uploads a PDF (or presses "Make the content map"):
//   1. one AI request: the lecture's lines with their ids ("3.12" = page 3, line 12) → the sections
//   2. one small AI request per section → its items
//   3. every item must quote the PDF word for word; items whose quote isn't in the section's
//      text are dropped, so the AI can't add facts that aren't in the lecture
// Without a real AI (test mode), a simple map is made from the headings and sentences instead.
//
// What the AI receives: the lecture's text only. Nothing about any participant.
//
// The map, as stored with the material (and copied into every session that uses it):
//   { version, madeWith, madeAt, ms, dropped, sections: [{
//       id: "s1", title, keyIdeas: [...], words,
//       start: { page, y }, end: { page, y },      y: 0 = top of the page, 1 = bottom
//       items: [{ id: "s1-q1", kind: "question", question, options, answer, page, quote, forQuiz },
//               { id: "s1-f1", kind: "flashcard", front, back, page, quote },
//               { id: "s1-e", kind: "explanation", text, page, quote },
//               { id: "s1-x", kind: "example", text, page, quote }] }] }

import { aiStatus, complete } from "./ai.js";
import { parseQuiz, quizVersion } from "./quiz.js";

export const MAP_VERSION = "map-1";
export const MAX_QUIZ_QUESTIONS = 10;
const MAX_SECTIONS = 20;
const PART_CHARS = 24000; // lecture text per section request; longer lectures go in parts
const SECTION_CHARS = 12000; // a section's text per item request
const CONCURRENCY = 3; // item requests at the same time
const MAX_TOKENS = 4000;
const HEADING_SIZE = 1.25; // a line this much bigger than the body text is probably a heading
const MIN_QUOTE_WORDS = 3;

// ---------------------------------------------------------------- text helpers

const wordCount = (text) => (text.match(/[\p{L}\p{N}]+/gu) ?? []).length;

// For comparing a quote with the lecture: letters and digits only, lower case, single spaces
export function forMatching(text) {
  return String(text ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// Lines into running text; a word split at the end of a line ("multi-" + "modal") is joined
function joinLines(lines) {
  let text = "";
  for (const line of lines) {
    if (text.endsWith("-") && /^\p{Ll}/u.test(line))
      text = text.slice(0, -1) + line;
    else text += (text ? " " : "") + line;
  }
  return text;
}

function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

// The size of the body text: the font size most characters are set in
function bodySize(pages) {
  const chars = new Map();
  for (const { lines = [] } of pages) {
    for (const [, size, text] of lines)
      chars.set(size, (chars.get(size) ?? 0) + text.length);
  }
  return [...chars.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12;
}

/**
 * The lecture as a list of lines with ids, leaving out tiny text (running headers, page numbers).
 * @returns [{ id: "3.12", page, y, text, heading }]
 */
export function numberedLines(pages) {
  const body = bodySize(pages);
  const list = [];
  for (const { page, lines = [] } of pages) {
    let n = 0;
    for (const [y, size, text] of lines) {
      if (!text || size < body * 0.75) continue;
      n++;
      list.push({
        id: `${page}.${n}`,
        page,
        y,
        text,
        heading: size >= body * HEADING_SIZE,
      });
    }
  }
  return list;
}

// The first JSON object in an AI reply (the reply may add words or ``` around it)
function readJson(reply) {
  const text = String(reply ?? "").replace(/<think>[\s\S]*?<\/think>/g, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

const clean = (value, max) =>
  typeof value === "string"
    ? value.replace(/\s+/g, " ").trim().slice(0, max)
    : "";

async function inTurns(tasks, limit) {
  const results = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      results[i] = await tasks[i]();
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, tasks.length) }, worker),
  );
  return results;
}

// ---------------------------------------------------------------- 1. the sections

const SECTION_INSTRUCTIONS = `You prepare a lecture for a learning study. Below is the lecture's text. Every line starts with its id (page.line); lines marked ## are set in a bigger font, often headings.

Split the lecture into sections by topic, in reading order: between 2 and 12 sections, each usually starting at a heading. Leave nothing out: a section runs until the next one starts.

Reply with one JSON object and nothing else:
{"sections": [{"title": "...", "start": "1.4", "keyIdeas": ["...", "..."]}]}

title     a short title, taken from the lecture's heading where there is one
start     the id of the section's first line
keyIdeas  2 to 4 short sentences: what a reader should take away from this section, only what the text says

Write in the lecture's language.`;

function parts(lines) {
  const result = [[]];
  let size = 0;
  for (const line of lines) {
    const length = line.text.length + 12;
    if (size + length > PART_CHARS && result.at(-1).length) {
      result.push([]);
      size = 0;
    }
    result.at(-1).push(line);
    size += length;
  }
  return result;
}

async function aiSections(title, lines) {
  const index = new Map(lines.map((line, i) => [line.id, i]));
  const all = parts(lines);
  const found = [];
  let model = null;
  for (let p = 0; p < all.length; p++) {
    const part = all[p];
    const note =
      all.length > 1
        ? `This is part ${p + 1} of ${all.length} of the lecture: split only this part.\n\n`
        : "";
    const text = part
      .map((line) => `${line.id}|${line.heading ? "## " : ""}${line.text}`)
      .join("\n");
    const reply = await complete(
      [
        { role: "system", content: SECTION_INSTRUCTIONS },
        { role: "user", content: `${note}Lecture: "${title}"\n\n${text}` },
      ],
      { temperature: 0, maxTokens: MAX_TOKENS },
    );
    model = reply.model;
    for (const raw of readJson(reply.text)?.sections ?? []) {
      const start = index.get(String(raw?.start ?? "").trim());
      const name = clean(raw?.title, 120);
      if (start === undefined || !name) continue;
      const keyIdeas = (Array.isArray(raw.keyIdeas) ? raw.keyIdeas : [])
        .map((k) => clean(k, 300))
        .filter(Boolean)
        .slice(0, 4);
      found.push({ title: name, start, keyIdeas });
    }
  }
  return { sections: found, model };
}

// Without the AI: a new section at every heading (a heading over two lines counts once), or at
// every page when there are hardly any headings
function headingSections(lines) {
  let starts = lines
    .map((line, i) => (line.heading && !lines[i - 1]?.heading ? i : -1))
    .filter((i) => i >= 0);
  if (starts.length < 2) {
    starts = lines
      .map((line, i) => (i === 0 || line.page !== lines[i - 1].page ? i : -1))
      .filter((i) => i >= 0);
    return starts.map((start) => ({
      title: lines[start].text.slice(0, 120),
      start,
      keyIdeas: [],
    }));
  }
  return starts.map((start) => {
    const heading = [];
    for (let i = start; i < lines.length && lines[i].heading; i++)
      heading.push(lines[i].text);
    return { title: heading.join(" ").slice(0, 120), start, keyIdeas: [] };
  });
}

// In reading order, no two at the same line, the first at the very beginning, at most MAX_SECTIONS
function orderSections(found, lines) {
  const sorted = [...found].sort((a, b) => a.start - b.start);
  const kept = [];
  for (const section of sorted) {
    if (kept.length && kept.at(-1).start === section.start) continue;
    kept.push(section);
  }
  if (kept.length === 0) return [];
  kept[0] = { ...kept[0], start: 0 };
  while (kept.length > MAX_SECTIONS) {
    // merge the smallest section into the one before it
    let smallest = 1;
    for (let i = 1; i < kept.length; i++) {
      const size = (kept[i + 1]?.start ?? lines.length) - kept[i].start;
      const best =
        (kept[smallest + 1]?.start ?? lines.length) - kept[smallest].start;
      if (size < best) smallest = i;
    }
    kept.splice(smallest, 1);
  }
  return kept;
}

// Each section's lines, where it starts and ends, and its text per page
function withText(sections, lines) {
  const last = lines.at(-1);
  return sections.map((section, i) => {
    const endIndex = sections[i + 1]?.start ?? lines.length;
    const own = lines.slice(section.start, endIndex);
    const pages = new Map();
    for (const line of own)
      pages.set(line.page, [...(pages.get(line.page) ?? []), line.text]);
    const next = lines[endIndex];
    return {
      ...section,
      id: `s${i + 1}`,
      lines: own,
      pageTexts: [...pages.entries()].map(([page, texts]) => ({
        page,
        text: joinLines(texts),
      })),
      text: joinLines(own.map((line) => line.text)),
      startAt: { page: own[0].page, y: own[0].y },
      endAt: next ? { page: next.page, y: next.y } : { page: last.page, y: 1 },
    };
  });
}

// ---------------------------------------------------------------- 2. the items of a section

const ITEM_INSTRUCTIONS = `You prepare a lecture for a learning study: short learning activities for one section of it, used when a learner seems confused, bored or stuck. Use only what the section's text says. Write in the lecture's language.

Reply with one JSON object and nothing else:
{"questions": [{"question": "...", "options": ["...", "...", "...", "..."], "answer": 0, "page": 3, "quote": "..."}],
 "flashcards": [{"front": "...", "back": "...", "page": 3, "quote": "..."}],
 "explanation": {"text": "...", "page": 3, "quote": "..."},
 "example": {"text": "...", "page": 3, "quote": "..."} or null}

questions    3 multiple-choice questions that check understanding of the section's key ideas, not trivia. 4 options each with exactly one right (answer = its position, 0 to 3). The wrong options must sound plausible but be clearly wrong according to the text. No "I don't know", "all of the above" or "none of the above".
flashcards   3 flashcards: front a term or a short question, back the answer in one sentence.
explanation  the section's main idea in plain, simple words for a learner who is confused, at most 80 words.
example      a short worked example, only if the section explains a method, procedure or calculation; otherwise null.
quote        for every item: a short passage (5 to 25 words) copied word for word from the section's text that shows the item is right
page         the page that passage is on`;

function sectionPrompt(section) {
  let text = section.pageTexts
    .map(({ page, text: pageText }) => `[page ${page}]\n${pageText}`)
    .join("\n");
  if (text.length > SECTION_CHARS) text = `${text.slice(0, SECTION_CHARS)} …`;
  const ideas = section.keyIdeas.length
    ? `Key ideas:\n${section.keyIdeas.map((k) => `- ${k}`).join("\n")}\n\n`
    : "";
  return `Section: "${section.title}"\n${ideas}Text:\n${text}`;
}

// Where a quote is: the page of the section whose text holds it, or null when it isn't there
function findQuote(section, quote) {
  const wanted = forMatching(quote);
  if (wanted.split(" ").length < MIN_QUOTE_WORDS) return null;
  for (const { page, text } of section.pageTexts) {
    if (forMatching(text).includes(wanted)) return page;
  }
  return forMatching(section.text).includes(wanted)
    ? section.startAt.page
    : null;
}

const NOT_AN_OPTION =
  /^(i\s*(do\s*not|don'?t)\s*know|all of the above|none of the above)\.?$/i;

/**
 * Checks the items the AI wrote for one section; returns { items, dropped }.
 * Items with a missing or invented quote, or in the wrong shape, are dropped.
 */
export function checkItems(section, raw) {
  const items = [];
  let dropped = 0;
  const sourced = (item, page) =>
    page ? { ...item, page, quote: clean(item.quote, 400) } : null;
  const keep = (item) => {
    if (item) items.push(item);
    else dropped++;
  };

  (Array.isArray(raw?.questions) ? raw.questions : []).forEach((q, i) => {
    const question = clean(q?.question, 300);
    const options = (Array.isArray(q?.options) ? q.options : []).map((o) =>
      clean(o, 200),
    );
    const answer = q?.answer;
    const distinct = new Set(options.map((o) => o.toLowerCase()));
    const ok =
      question.length >= 5 &&
      options.length >= 3 &&
      options.length <= 6 &&
      options.every((o) => o && !NOT_AN_OPTION.test(o)) &&
      distinct.size === options.length &&
      Number.isInteger(answer) &&
      answer >= 0 &&
      answer < options.length;
    keep(
      ok
        ? sourced(
            {
              id: `${section.id}-q${i + 1}`,
              kind: "question",
              question,
              options,
              answer,
              quote: q.quote,
            },
            findQuote(section, q.quote),
          )
        : null,
    );
  });

  (Array.isArray(raw?.flashcards) ? raw.flashcards : []).forEach((f, i) => {
    const front = clean(f?.front, 200);
    const back = clean(f?.back, 400);
    keep(
      front && back
        ? sourced(
            {
              id: `${section.id}-f${i + 1}`,
              kind: "flashcard",
              front,
              back,
              quote: f.quote,
            },
            findQuote(section, f.quote),
          )
        : null,
    );
  });

  for (const [key, kind, suffix, max] of [
    ["explanation", "explanation", "e", 900],
    ["example", "example", "x", 1200],
  ]) {
    const value = raw?.[key];
    if (value === null || value === undefined) continue; // no example is fine
    const text = clean(value?.text, max);
    keep(
      text.length >= 20
        ? sourced(
            { id: `${section.id}-${suffix}`, kind, text, quote: value.quote },
            findQuote(section, value.quote),
          )
        : null,
    );
  }
  return { items, dropped };
}

async function aiItems(section) {
  const reply = await complete(
    [
      { role: "system", content: ITEM_INSTRUCTIONS },
      { role: "user", content: sectionPrompt(section) },
    ],
    { temperature: 0, maxTokens: MAX_TOKENS },
  );
  const raw = readJson(reply.text);
  if (!raw) return { items: [], dropped: 0, failed: true };
  return checkItems(section, raw);
}

// ---------------------------------------------------------------- without the AI (test mode)

const sentencesOf = (text) =>
  text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => wordCount(s) >= 6 && wordCount(s) <= 40);

const bodyText = (section) =>
  joinLines(
    section.lines.filter((line) => !line.heading).map((line) => line.text),
  );

function testItems(section, all) {
  const own = sentencesOf(bodyText(section));
  const others = all
    .filter((s) => s.id !== section.id)
    .flatMap((s) => sentencesOf(bodyText(s)));
  const raw = {
    questions: [],
    flashcards: [],
    explanation: null,
    example: null,
  };
  if (own.length) {
    const quote = own[0].split(" ").slice(0, 25).join(" ");
    raw.flashcards.push({ front: section.title, back: own[0], quote });
    raw.explanation = { text: own.slice(0, 2).join(" "), quote };
    if (others.length >= 3) {
      const pick = (i) => others[(hash(section.id) + i * 7) % others.length];
      const wrong = [...new Set([pick(0), pick(1), pick(2), pick(3), pick(4)])]
        .filter((s) => s !== own[0])
        .slice(0, 3);
      if (wrong.length === 3) {
        raw.questions.push({
          question: `Which of these does the section "${section.title}" say?`,
          options: [own[0], ...wrong],
          answer: 0,
          quote,
        });
      }
    }
  }
  return checkItems(section, raw);
}

// ---------------------------------------------------------------- 3. the quiz from the map

// Up to MAX_QUIZ_QUESTIONS sections, spread over the lecture
function quizSections(count) {
  if (count <= MAX_QUIZ_QUESTIONS) return [...Array(count).keys()];
  return [
    ...new Set(
      Array.from({ length: MAX_QUIZ_QUESTIONS }, (_, i) =>
        Math.round((i * (count - 1)) / (MAX_QUIZ_QUESTIONS - 1)),
      ),
    ),
  ];
}

/**
 * The first check question of each chosen section becomes a quiz question (forQuiz: true), with
 * the right answer moved to a varying position. Returns the quiz as stored with a material (the
 * same form as one written in Researcher tools), or null.
 */
export function quizFromMap(sections, mapVersion) {
  const lines = [
    `# Made from the content map (${mapVersion}): one question per section. Edit freely.`,
    "",
  ];
  let number = 0;
  for (const i of quizSections(sections.length)) {
    const question = sections[i].items.find((item) => item.kind === "question");
    if (!question) continue;
    question.forQuiz = true;
    const n = question.options.length;
    const target = (hash(question.question) + number) % n; // where the right answer goes: varies from question to question
    const shift = target - question.answer;
    const options = question.options.map(
      (_, k) => question.options[(((k - shift) % n) + n) % n],
    );
    number++;
    // (a line starting with #, - or * would be read as a note or an answer)
    const plain = (text) => text.replace(/^[\s#*-]+/, "");
    lines.push(`${number}. ${plain(question.question)}`);
    for (const option of options)
      lines.push(
        `${option === question.options[question.answer] ? "*" : "-"} ${plain(option)}`,
      );
    lines.push("");
  }
  if (number === 0) return null;
  const source = lines.join("\n").trim();
  const { questions, errors } = parseQuiz(source);
  if (errors.length || questions.length === 0) return null;
  return {
    version: quizVersion(questions),
    source,
    questions,
    updatedAt: new Date(),
    fromMap: mapVersion,
  };
}

// ---------------------------------------------------------------- making it

/**
 * Makes the content map of a lecture.
 * @param pages  the material's pages, with lines (lib/materials.js)
 * @returns { contentMap, quiz }
 */
export async function makeContentMap({ title, pages }) {
  const started = Date.now();
  const lines = numberedLines(pages);
  if (lines.length === 0) {
    throw Object.assign(
      new Error(
        "No text found in this PDF (perhaps scanned images), so there is nothing to map.",
      ),
      { status: 400 },
    );
  }

  const useAi = aiStatus().connected;
  let found = [];
  let model = "test";
  if (useAi) {
    const result = await aiSections(title, lines);
    found = result.sections;
    model = result.model;
  }
  let ordered = orderSections(found, lines);
  if (ordered.length === 0)
    ordered = orderSections(headingSections(lines), lines); // the AI found none
  const sections = withText(ordered, lines);

  let dropped = 0;
  let failed = 0;
  const results = useAi
    ? await inTurns(
        sections.map(
          (section) => () =>
            aiItems(section).catch((err) => {
              if (err?.status && err.status !== 502 && err.status !== 504)
                throw err; // e.g. the key was refused
              return { items: [], dropped: 0, failed: true };
            }),
        ),
        CONCURRENCY,
      )
    : sections.map((section) => testItems(section, sections));
  results.forEach((result, i) => {
    sections[i].items = result.items;
    dropped += result.dropped;
    if (result.failed) failed++;
  });
  if (useAi && failed === sections.length) {
    throw Object.assign(
      new Error(
        "The AI did not write usable items for any section. Please try again.",
      ),
      { status: 502 },
    );
  }

  const stored = sections.map((s) => ({
    id: s.id,
    title: s.title,
    keyIdeas: s.keyIdeas.length
      ? s.keyIdeas
      : sentencesOf(bodyText(s)).slice(0, 2),
    words: wordCount(s.text),
    start: s.startAt,
    end: s.endAt,
    items: s.items,
  }));
  const version = `m${hash(JSON.stringify(stored)).toString(16).padStart(8, "0")}`;
  const quiz = quizFromMap(stored, version);

  return {
    contentMap: {
      version,
      madeWith: `${model} (${MAP_VERSION})`,
      madeAt: new Date(),
      ms: Date.now() - started,
      dropped,
      failedSections: failed,
      sections: stored,
    },
    quiz,
  };
}

// For lists: how big a map is
export function mapSummary(contentMap) {
  if (!contentMap?.sections) return null;
  const items = contentMap.sections.flatMap((s) => s.items);
  return {
    version: contentMap.version,
    sections: contentMap.sections.length,
    items: items.filter((item) => !item.forQuiz).length,
    quizQuestions: items.filter((item) => item.forQuiz).length,
    dropped: contentMap.dropped,
    madeWith: contentMap.madeWith,
    madeAt: contentMap.madeAt,
  };
}
