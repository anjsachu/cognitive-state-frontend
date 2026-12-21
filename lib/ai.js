// lib/ai.js
// Answers a learner's question with an AI, using the text of the lecture.
//
// Works with any AI service that offers an "OpenAI-compatible" chat API, for example
// OpenAI, GWDG Chat AI (for German universities, hosted in Germany), your university's own
// AI gateway, Mistral, or a model on your own computer with Ollama.
// Set these in .env.local (never in the code, never in the browser), then restart npm run dev:
//
//   AI_BASE_URL   the address of the API, e.g. https://api.openai.com/v1
//                 or https://chat-ai.academiccloud.de/v1
//   AI_API_KEY    the key from that service (not needed for Ollama)
//   AI_MODEL      which model answers (the model's id from the service's list of models)
//
// Optional:
//   AI_REASONING_EFFORT   for "reasoning" models (e.g. OpenAI's): none, low, medium, ...
//                         Low values answer faster, which matters while a participant waits.
//                         (The notes check can have its own: reasoningEffort in lib/notesCheck.json.)
//   AI_MAX_TOKENS         most tokens the AI may produce per answer, reasoning included (default 2000)
//   AI_MAX_CONTEXT_CHARS  how much lecture text to send at most (default 40000, about 10,000 tokens)
//   AI_TIMEOUT_MS         how long to wait for an answer (default 45000)
//
// Services differ a little: newer OpenAI models want "max_completion_tokens" instead of
// "max_tokens" and some accept no temperature. If the service refuses one of these settings,
// the request is sent again without it, and that is remembered until the next restart
// (the server log says so once).
//
// Without AI_BASE_URL and AI_MODEL the box stays in test mode and gives a fixed answer.
//
// What the AI receives: the instructions below, the lecture text, the page on screen,
// the last few questions and answers of this session, and the new question.
// Nothing about the participant (no participant code, no session id).
//
// Every answer is saved with "<model> (prompt <PROMPT_VERSION>, ...)", so the data shows which
// AI and which settings produced it. If you change INSTRUCTIONS, change PROMPT_VERSION too.
//
// The lecture text comes from lectureParts(): the page texts saved when the PDF was uploaded.
// Later it can return other material the same way, e.g. a video transcript in time segments:
// it only has to return [{ label: "Page 3" or "02:15–04:30", page, text }].

import { getDb, COLLECTIONS } from "./mongodb.js";

export const MAX_QUESTION_LENGTH = 2000;
export const MAX_HISTORY_MESSAGES = 6; // the last 3 questions and answers

export const PROMPT_VERSION = "tutor-1";

const INSTRUCTIONS = `You are a tutor in a learning study. A student is reading a lecture, taking notes, and asks you questions about it.

- Answer based on the lecture text below. If the lecture does not cover the question, say so in one sentence, then answer briefly from general knowledge.
- Point to the page when it helps, for example "(page 3)".
- Be short: at most about 120 words, in plain sentences. Use a short list only for steps or several separate items.
- Answer in the language of the question.
- If the question is unclear, ask one short question back.`;

const TEST_MODEL = "test";
const TEST_DELAY_MS = 800;
const TEMPERATURE = 0.3; // low: similar questions get similar answers for every participant

// ---------------------------------------------------------------- settings

function config() {
  const baseUrl = (process.env.AI_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const model = (process.env.AI_MODEL ?? "").trim();
  return {
    baseUrl,
    model,
    apiKey: (process.env.AI_API_KEY ?? "").trim(),
    reasoningEffort: (process.env.AI_REASONING_EFFORT ?? "").trim() || null,
    maxTokens: Number(process.env.AI_MAX_TOKENS) || 2000,
    maxContextChars: Number(process.env.AI_MAX_CONTEXT_CHARS) || 40000,
    timeoutMs: Number(process.env.AI_TIMEOUT_MS) || 45000,
    connected: Boolean(baseUrl && model),
  };
}

// What this service refused once, so we stop sending it (until the next restart)
const refused = {
  maxTokens: false,
  temperature: false,
  reasoningEffort: false,
};
function isOpenAi(baseUrl) {
  try {
    return /(^|\.)api\.openai\.com$/.test(new URL(baseUrl).host);
  } catch {
    return false;
  }
}

// Recorded with every answer, e.g. "gpt-x (prompt tutor-1, effort low, default temperature)"
function settingsLabel() {
  const { reasoningEffort } = config();
  const parts = [`prompt ${PROMPT_VERSION}`];
  if (reasoningEffort && !refused.reasoningEffort)
    parts.push(`effort ${reasoningEffort}`);
  if (refused.temperature) parts.push("default temperature");
  return parts.join(", ");
}

// For the researcher tools and the study page: is a real AI set up?
export function aiStatus() {
  const { connected, model } = config();
  return { connected, model: connected ? model : null };
}

// An AI problem. `message` is safe to show to a participant,
// `detail` tells the researcher what to fix (server log and researcher tools only).
export class AiError extends Error {
  constructor(status, message, detail) {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

// ---------------------------------------------------------------- the lecture text

// The lecture as parts with a label. Today: one part per PDF page.
async function lectureParts(materialId) {
  if (!materialId || materialId === "none") return { title: null, parts: [] };
  const db = await getDb();
  const material = await db
    .collection(COLLECTIONS.materials)
    .findOne({ materialId }, { projection: { _id: 0, title: 1, pages: 1 } });
  if (!material) return { title: null, parts: [] };
  const parts = (material.pages ?? [])
    .filter((p) => p.text)
    .map((p) => ({ label: `Page ${p.page}`, page: p.page, text: p.text }));
  return { title: material.title, parts };
}

// All parts if they fit, otherwise the parts closest to the page on screen.
export function pickParts(parts, page, maxChars) {
  const size = (p) => p.label.length + p.text.length + 10;
  const total = parts.reduce((sum, p) => sum + size(p), 0);
  if (total <= maxChars) return { parts, complete: true };

  const centre = page ?? 1;
  const byDistance = [...parts].sort(
    (a, b) =>
      Math.abs(a.page - centre) - Math.abs(b.page - centre) || a.page - b.page,
  );
  const chosen = [];
  let used = 0;
  for (const part of byDistance) {
    if (used + size(part) > maxChars) {
      if (chosen.length === 0)
        chosen.push({ ...part, text: part.text.slice(0, maxChars) }); // one very long page
      continue;
    }
    chosen.push(part);
    used += size(part);
  }
  return { parts: chosen.sort((a, b) => a.page - b.page), complete: false };
}

function systemMessage({ title, parts, complete, page }) {
  if (parts.length === 0) {
    return `${INSTRUCTIONS}\n\nThere is no lecture text in this session. Answer briefly from general knowledge.`;
  }
  const lines = [INSTRUCTIONS, "", `Lecture: "${title ?? "Lecture"}"`];
  if (page) lines.push(`The student is looking at page ${page} right now.`);
  if (!complete)
    lines.push(
      "The lecture is long, so only the pages around that page are included below.",
    );
  lines.push("");
  for (const part of parts) lines.push(`--- ${part.label} ---`, part.text, "");
  return lines.join("\n");
}

// ---------------------------------------------------------------- talking to the AI service

// The reasoning effort of one request: its own (e.g. the notes check, lib/notesCheck.json), or AI_REASONING_EFFORT
function effortOf(own) {
  return (typeof own === "string" && own.trim()) || config().reasoningEffort;
}

// Sends the request; if the service refuses a setting it doesn't support, sends it again without it.
// temperature: TEMPERATURE for the tutor's answers, 0 for labels (the same question, the same label)
// maxTokens: more than AI_MAX_TOKENS for longer replies (e.g. the content map, lib/contentMap.js)
// reasoningEffort: this request's own effort instead of AI_REASONING_EFFORT (null: AI_REASONING_EFFORT)
async function send(
  messages,
  {
    temperature = TEMPERATURE,
    maxTokens: atLeast = 0,
    reasoningEffort: own = null,
  } = {},
) {
  const { baseUrl, model, apiKey, timeoutMs } = config();
  const reasoningEffort = effortOf(own);
  const maxTokens = Math.max(config().maxTokens, atLeast);
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (isOpenAi(baseUrl)) refused.maxTokens = true; // OpenAI: always max_completion_tokens

  for (let attempt = 0; ; attempt++) {
    const body = { model, messages };
    if (refused.maxTokens) body.max_completion_tokens = maxTokens;
    else body.max_tokens = maxTokens;
    if (!refused.temperature) body.temperature = temperature;
    if (reasoningEffort && !refused.reasoningEffort)
      body.reasoning_effort = reasoningEffort;

    let res;
    try {
      res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (err?.name === "TimeoutError" || err?.name === "AbortError") {
        throw new AiError(
          504,
          "The AI took too long to answer. Please try again.",
          `No answer within ${timeoutMs / 1000} s.`,
        );
      }
      throw new AiError(
        502,
        "The AI is not available right now. Please tell the researcher.",
        `Could not reach ${baseUrl} (${err?.cause?.code ?? err?.message}). Check AI_BASE_URL and the internet connection.`,
      );
    }
    const data = await res.json().catch(() => null);

    if (res.status === 400 && attempt < 3) {
      const said = `${data?.error?.param ?? ""} ${data?.error?.message ?? data?.message ?? ""}`;
      if (!refused.maxTokens && /max_tokens/.test(said)) {
        refused.maxTokens = true;
        console.warn(
          "[ai] This model wants max_completion_tokens instead of max_tokens: using that from now on.",
        );
        continue;
      }
      if (!refused.temperature && /temperature/.test(said)) {
        refused.temperature = true;
        console.warn(
          "[ai] This model accepts no temperature setting: using its default from now on.",
        );
        continue;
      }
      if (body.reasoning_effort && /reasoning[_ ]effort/.test(said)) {
        refused.reasoningEffort = true;
        console.warn(
          `[ai] This model does not accept the reasoning effort "${reasoningEffort}": using its default from now on. ` +
            "Set a value it supports (often low) in AI_REASONING_EFFORT (or reasoningEffort in lib/notesCheck.json).",
        );
        continue;
      }
    }
    return { res, data };
  }
}

async function chat(messages, options) {
  const { model } = config();
  const { res, data } = await send(messages, options);

  if (!res.ok) {
    const said = String(
      data?.error?.message ?? data?.message ?? data?.detail ?? "",
    ).slice(0, 300);
    if (res.status === 429) {
      throw new AiError(
        429,
        "The AI is busy right now. Please try again in a moment.",
        `Too many requests (429). ${said}`,
      );
    }
    const hint =
      res.status === 401 || res.status === 403
        ? "The service refused the key: check AI_API_KEY."
        : res.status === 404
          ? "Check AI_BASE_URL (it usually ends in /v1) and AI_MODEL."
          : "";
    throw new AiError(
      502,
      "The AI is not available right now. Please tell the researcher.",
      `The AI service answered with error ${res.status}. ${hint} ${said}`.trim(),
    );
  }

  const choice = data?.choices?.[0];
  const content = choice?.message?.content;
  // Some models write their reasoning between <think> tags before the answer: not for the student
  const answer =
    typeof content === "string"
      ? content.replace(/<think>[\s\S]*?<\/think>/g, "").trim()
      : "";
  if (!answer) {
    const detail =
      choice?.finish_reason === "length"
        ? "The answer was cut off before any text: the model used all its tokens for reasoning. " +
          "Set AI_REASONING_EFFORT=low (or none) or a higher AI_MAX_TOKENS."
        : "The AI service sent an empty answer.";
    throw new AiError(502, "The AI did not answer. Please try again.", detail);
  }
  // tokens used (reasoning included in completion), when the service says
  const usage = {
    promptTokens: Number(data?.usage?.prompt_tokens) || 0,
    completionTokens: Number(data?.usage?.completion_tokens) || 0,
    reasoningTokens:
      Number(data?.usage?.completion_tokens_details?.reasoning_tokens) || 0,
  };
  return { answer, model: data?.model || model, usage };
}

// ---------------------------------------------------------------- what the routes use

/**
 * @param question    the learner's question (trimmed, at most MAX_QUESTION_LENGTH characters)
 * @param history     earlier messages of this session: [{ role: "you" | "ai", text }], oldest first
 * @param materialId  the lecture of this session, or null
 * @param page        the PDF page on screen when the question was sent, or null
 * @returns { answer, model }
 */
export async function answerQuestion({
  question,
  history = [],
  materialId,
  page,
}) {
  const { connected, maxContextChars } = config();

  if (!connected) {
    await new Promise((resolve) => setTimeout(resolve, TEST_DELAY_MS));
    const where = page ? ` while you were on page ${page}` : "";
    return {
      answer:
        `Test answer: the AI is not connected yet. ` +
        `Your question (${question.length} characters) was received${where}. ` +
        `In the real study, the AI's answer about ${materialId && materialId !== "none" ? "the lecture" : "your question"} will appear here.`,
      model: TEST_MODEL,
    };
  }

  const { title, parts } = await lectureParts(materialId);
  const picked = pickParts(parts, page, maxContextChars);
  const messages = [
    { role: "system", content: systemMessage({ title, ...picked, page }) },
    ...history.map((m) => ({
      role: m.role === "you" ? "user" : "assistant",
      content: m.text,
    })),
    { role: "user", content: question },
  ];

  const { answer, model } = await chat(messages);
  return { answer, model: `${model} (${settingsLabel()})` };
}

/**
 * One request with your own messages, for other uses than answering (e.g. labelling a question,
 * see lib/questionLabel.js, or making a content map, lib/contentMap.js). Same service, settings and
 * error handling as the answers. maxTokens: at least this many tokens for the reply.
 * reasoningEffort: this request's own effort (null: AI_REASONING_EFFORT).
 * @returns { text, model, usage } where model is e.g. "gpt-x (effort none)"
 *          and usage { promptTokens, completionTokens, reasoningTokens }
 */
export async function complete(
  messages,
  { temperature = 0, maxTokens = 0, reasoningEffort = null } = {},
) {
  const { answer, model, usage } = await chat(messages, {
    temperature,
    maxTokens,
    reasoningEffort,
  });
  const used = effortOf(reasoningEffort);
  const effort = used && !refused.reasoningEffort ? ` (effort ${used})` : "";
  return { text: answer, model: `${model}${effort}`, usage };
}

// "Test the AI" in the researcher tools: one tiny request
export async function checkAi() {
  const { connected } = config();
  if (!connected) {
    throw new AiError(
      400,
      "No AI set up.",
      "No AI set up. Add AI_BASE_URL, AI_API_KEY and AI_MODEL to .env.local, then restart npm run dev.",
    );
  }
  const started = Date.now();
  const { answer, model } = await chat([
    { role: "system", content: "Reply with the single word OK." },
    { role: "user", content: "Are you there?" },
  ]);
  return {
    model: `${model} (${settingsLabel()})`,
    reply: answer.slice(0, 100),
    ms: Date.now() - started,
  };
}
