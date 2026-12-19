"use client";

// components/study/ModelStates.js
// Records what the camera and voice models predict, on the same clock as everything else,
// so the dataset holds the text behaviour, the participant's own answers and the models'
// predictions side by side. Only the predictions are recorded, never a picture or sound.
//
// Any code on the study page that gets a prediction (e.g. from the NEURA backend) sends it
// as a browser event:
//
//   window.dispatchEvent(new CustomEvent("neura:prediction", { detail: {
//     source: "camera",              // camera | voice | fusion | text
//     model: "alertness",            // alertness | engagement | boredom | confusion | frustration | emotion
//     label: "drowsy",               // the predicted class (see lib/labels.json)
//     probs: { alert: 0.1, low_vigilant: 0.08, drowsy: 0.82 },   // optional: every class
//     confidence: 0.82,              // optional: taken from probs if left out
//     modelVersion: "uta-rldd-2026-11",                          // optional
//     latencyMs: 140,                // optional: how long the prediction took
//     modelScore: 62.5,              // optional: the model's own score from 0 to 100 (the engagement
//                                    //   model's states arrive as one: the expected level)
//     chatId: "a1b2c3d4",            // optional: the AI question it belongs to (text labels)
//   }}));
//
// Sources: camera and voice (the NEURA models, sent by NeuraConnection.js), fusion (their combination
// from the backend) and text (the AI's labels of the learner's questions, sent by AiChat.js).
// LiveState.js turns them into one live state and records it with source "live".
//
// One model with several outputs (like the engagement model) sends one event per output.
// Each prediction is recorded as a model_state event (see lib/eventSchema.js). At most one per
// second for each source and model is kept, so a fast model doesn't flood the data.
// Camera predictions are only recorded if the participant agreed to the camera, voice
// predictions only with the microphone agreement, fusion with either; text labels come with
// the agreement to record how they work, which every session has.

import { useEffect, useRef } from "react";
import { useLogger } from "./LoggerProvider.js";
import labelSpec from "../../lib/labels.json";

export const PREDICTION_EVENT = "neura:prediction";
export const SOURCES = ["camera", "voice", "fusion", "text"];
// The classes each model may predict, from lib/labels.json (the one shared list). The engagement
// model may use DAiSEE's four levels or the three it was trained on (engagement: low / high /
// very_high; the others: none / low / high): both are accepted, the analysis merges them.
export const LABELS = Object.fromEntries(
  Object.entries(labelSpec.states).map(([model, spec]) => [
    model,
    [...new Set([...spec.classes, ...Object.keys(spec.fromLevel ?? {})])],
  ]),
);
// Other names models often use for the same class (also from lib/labels.json)
const ALIASES = labelSpec.aliases.names;
const MIN_GAP_MS = 1000; // at most one prediction per second for each source and model
const NEEDS_CONSENT = {
  camera: ["camera"],
  voice: ["mic"],
  fusion: ["camera", "mic"],
  text: ["logging"],
};

function cleanName(value) {
  const name = String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return ALIASES[name] ?? name;
}

/**
 * Checks one prediction and turns it into the fields of a model_state event.
 * @returns { fields } or { error }
 */
export function cleanPrediction(detail) {
  if (!detail || typeof detail !== "object")
    return { error: "a prediction must be an object" };
  const source = cleanName(detail.source);
  const model = cleanName(detail.model);
  if (!SOURCES.includes(source))
    return { error: `unknown source "${detail.source}"` };
  if (!LABELS[model]) return { error: `unknown model "${detail.model}"` };
  const label = cleanName(detail.label);
  if (!LABELS[model].includes(label))
    return { error: `"${detail.label}" is not a class of the ${model} model` };

  const fields = { target: "page", source, model, label };

  if (detail.probs && typeof detail.probs === "object") {
    const parts = [];
    for (const [name, p] of Object.entries(detail.probs)) {
      const cls = cleanName(name);
      if (
        !LABELS[model].includes(cls) ||
        typeof p !== "number" ||
        !(p >= 0 && p <= 1)
      )
        continue;
      parts.push(`${cls}:${p.toFixed(3)}`);
    }
    if (parts.length) fields.probs = parts.join(";").slice(0, 200);
  }

  let confidence = detail.confidence;
  if (confidence === undefined && fields.probs) {
    const own = fields.probs
      .split(";")
      .find((part) => part.startsWith(`${label}:`));
    confidence = own ? Number(own.split(":")[1]) : undefined;
  }
  if (typeof confidence === "number" && confidence >= 0 && confidence <= 1)
    fields.confidence = confidence;

  if (typeof detail.modelVersion === "string" && detail.modelVersion.trim()) {
    fields.modelVersion = detail.modelVersion.trim().slice(0, 100);
  }
  if (
    typeof detail.latencyMs === "number" &&
    Number.isFinite(detail.latencyMs) &&
    detail.latencyMs >= 0
  ) {
    fields.responseMs = Math.round(detail.latencyMs);
  }
  if (typeof detail.chatId === "string" && /^[\w-]{1,40}$/.test(detail.chatId))
    fields.chatId = detail.chatId;
  if (
    typeof detail.modelScore === "number" &&
    detail.modelScore >= 0 &&
    detail.modelScore <= 100
  ) {
    fields.modelScore = Math.round(detail.modelScore * 10) / 10;
  }
  return { fields };
}

// Sends a prediction from code inside the app (code outside React can dispatch the event itself)
export function sendPrediction(detail) {
  window.dispatchEvent(new CustomEvent(PREDICTION_EVENT, { detail }));
}

export default function ModelStates() {
  const { session, log } = useLogger();
  const lastLogged = useRef(new Map()); // "camera:emotion" -> performance.now()
  const warned = useRef(new Set());

  useEffect(() => {
    if (!session) return;
    const consent = session.consent ?? {};

    const warnOnce = (text) => {
      if (warned.current.has(text)) return;
      warned.current.add(text);
      console.warn(`[model states] ${text}`);
    };

    const onPrediction = (e) => {
      const { fields, error } = cleanPrediction(e.detail);
      if (error) return warnOnce(`prediction not recorded: ${error}`);
      if (!NEEDS_CONSENT[fields.source].some((key) => consent[key] === true)) {
        return warnOnce(
          `${fields.source} predictions not recorded: the participant did not agree to it`,
        );
      }
      const key = `${fields.source}:${fields.model}`;
      const now = performance.now();
      if (now - (lastLogged.current.get(key) ?? -Infinity) < MIN_GAP_MS) return;
      lastLogged.current.set(key, now);
      log("model_state", fields);
    };

    window.addEventListener(PREDICTION_EVENT, onPrediction);
    return () => window.removeEventListener(PREDICTION_EVENT, onPrediction);
  }, [session, log]);

  return null;
}

// Made-up predictions for the testing strip's "Send test predictions" button
export function sendTestPredictions() {
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const spread = (classes, label) => {
    const rest = (1 - 0.7) / (classes.length - 1);
    return Object.fromEntries(
      classes.map((c) => [c, c === label ? 0.7 : rest]),
    );
  };
  for (const [model, { classes }] of Object.entries(labelSpec.states)) {
    const label = pick(classes);
    sendPrediction({
      source: "camera",
      model,
      label,
      probs: spread(classes, label),
      modelVersion: "test",
      latencyMs: 120,
    });
  }
  const emotions = labelSpec.states.emotion.classes;
  const label = pick(emotions);
  sendPrediction({
    source: "voice",
    model: "emotion",
    label,
    probs: spread(emotions, label),
    modelVersion: "test",
  });
}
