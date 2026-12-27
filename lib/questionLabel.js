import labelSpec from "./labels.json";
import questionLabels from "./questionLabels.json";
import { aiStatus, complete } from "./ai.js";

export const LABEL_VERSION = questionLabels.version;
const EMOTIONS = labelSpec.states.emotion.classes;
const STATES = Object.keys(labelSpec.states).filter(
  (name) => labelSpec.states[name].fromLevel,
);
const LEVELS = labelSpec.levels.values;
const INSTRUCTIONS = questionLabels.instructions
  .join("\n")
  .replace("{EMOTIONS}", EMOTIONS.join(", "));
const KINDS = new Set(questionLabels.kinds);
const BLOOM = new Set(questionLabels.bloom);

export function levelOf(value) {
  if (typeof value === "boolean") return null;
  if (typeof value === "number" && [0, 1, 2, 3].includes(value)) return value;
  const text = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[_\s]+/g, "_");
  if (/^[0-3]$/.test(text)) return Number(text);
  const index = LEVELS.indexOf(text);
  return index >= 0 ? index : null;
}

export function readLabels(reply) {
  const text = String(reply ?? "").replace(/<think>[\s\S]*?<\/think>/g, "");
  const found = text.match(/\{[\s\S]*\}/);
  let parsed = {};
  try {
    parsed = found ? JSON.parse(found[0]) : {};
  } catch {
    parsed = {};
  }
  const labels = {};
  for (const state of STATES) labels[state] = levelOf(parsed[state]);
  const emotion = String(parsed.emotion ?? "")
    .trim()
    .toLowerCase();
  labels.emotion = EMOTIONS.includes(emotion) ? emotion : null;
  labels.kind = KINDS.has(parsed.kind) ? parsed.kind : null;
  labels.bloom = BLOOM.has(parsed.bloom) ? parsed.bloom : null;
  return labels;
}

function testLabels(question) {
  const q = question.toLowerCase();
  const confused =
    /don'?t (understand|get)|confus|again|simpler|makes no sense|verstehe nicht/.test(
      q,
    );
  const frustrated = /makes no sense|useless|!!/.test(q);
  return {
    engagement: q.startsWith("why") ? 3 : 2,
    boredom: 0,
    confusion: confused ? 3 : 0,
    frustration: frustrated ? 3 : 0,
    emotion: frustrated ? "angry" : "neutral",
    kind: q.startsWith("why") ? "why_how" : "clarify",
    bloom: "understand",
  };
}

export async function labelQuestion({ question, previous = null }) {
  if (!aiStatus().connected)
    return { labels: testLabels(question), model: `test (${LABEL_VERSION})` };

  let content = questionLabels.question.replace("{question}", () => question);
  if (previous)
    content = `${questionLabels.previous.replace("{previous}", () => previous)}\n\n${content}`;
  const { text, model } = await complete(
    [
      { role: "system", content: INSTRUCTIONS },
      { role: "user", content },
    ],
    { temperature: 0 },
  );
  return { labels: readLabels(text), model: `${model} (${LABEL_VERSION})` };
}
