// lib/neura/predictions.js
// What the NEURA backend's answers mean for the study app: each result becomes predictions in
// the shared states and classes of lib/labels.json, ready for sendPrediction() (see
// components/study/ModelStates.js, which records them). No browser APIs here, so it can be
// tested with Node.
//
// The backend (backend/main.py) answers on one connection:
//   cognitive      once a second, after the 3-minute calibration (status "ok"):
//                    alertness   alert / low vigilant / drowsy in %, from the last 60 s of face data
//                    engagement  the engagement model's four states, each as an expected level from
//                                0 to 100 (0 = its lowest level, 50 = the middle one, 100 = the highest)
//   face_emotion   per face picture: the 7 emotions (smoothed over the last pictures)
//   voice_emotion  per spoken sentence: the 7 emotions (speech: false when it wasn't speech)
//   emotion_fused  face and voice combined
//
// The engagement states arrive as one number, not as a probability per level, so the recorded
// class is the level nearest to it (below 25 the lowest, from 75 the highest, the middle one in
// between) and the number itself is kept as modelScore.

import labelSpec from "../labels.json";

export const MODEL_VERSION = "neura-backend";
const STATES = {
  Engagement: "engagement",
  Boredom: "boredom",
  Confusion: "confusion",
  Frustration: "frustration",
};

// The 52 MediaPipe face movement scores, in MediaPipe's own order. The backend needs their names
// when a session starts; the camera's first frame gives the same list.
export const BLENDSHAPE_NAMES = [
  "_neutral", "browDownLeft", "browDownRight", "browInnerUp", "browOuterUpLeft", "browOuterUpRight", "cheekPuff",
  "cheekSquintLeft", "cheekSquintRight", "eyeBlinkLeft", "eyeBlinkRight", "eyeLookDownLeft", "eyeLookDownRight",
  "eyeLookInLeft", "eyeLookInRight", "eyeLookOutLeft", "eyeLookOutRight", "eyeLookUpLeft", "eyeLookUpRight",
  "eyeSquintLeft", "eyeSquintRight", "eyeWideLeft", "eyeWideRight", "jawForward", "jawLeft", "jawOpen", "jawRight",
  "mouthClose", "mouthDimpleLeft", "mouthDimpleRight", "mouthFrownLeft", "mouthFrownRight", "mouthFunnel", "mouthLeft",
  "mouthLowerDownLeft", "mouthLowerDownRight", "mouthPressLeft", "mouthPressRight", "mouthPucker", "mouthRight",
  "mouthRollLower", "mouthRollUpper", "mouthShrugLower", "mouthShrugUpper", "mouthSmileLeft", "mouthSmileRight",
  "mouthStretchLeft", "mouthStretchRight", "mouthUpperUpLeft", "mouthUpperUpRight", "noseSneerLeft", "noseSneerRight",
]; // prettier-ignore

const round = (value, digits) =>
  Math.round(value * 10 ** digits) / 10 ** digits;

// The class nearest to an engagement-model score (0 to 100) on the camera models' three levels
export function levelOf(model, score) {
  const classes = labelSpec.states[model]?.classes;
  if (!classes || !Number.isFinite(score)) return null;
  return classes[score < 25 ? 0 : score < 75 ? 1 : 2];
}

// { name: number } -> the name with the largest number
function largest(values) {
  let best = null;
  for (const [name, value] of Object.entries(values))
    if (best === null || value > values[best]) best = name;
  return best;
}

// Keeps only numbers from 0 to `top`, scaled to 0-1
function probabilities(values, top = 1) {
  const out = {};
  for (const [name, value] of Object.entries(values ?? {})) {
    if (typeof value === "number" && value >= 0 && value <= top)
      out[name] = round(value / top, 4);
  }
  return out;
}

function emotion(source, message, extra) {
  const probs = probabilities(message.probabilities);
  const label =
    typeof message.emotion === "string" ? message.emotion : largest(probs);
  if (!label) return [];
  return [
    {
      source,
      model: "emotion",
      label,
      probs,
      modelVersion: MODEL_VERSION,
      ...extra,
    },
  ];
}

/**
 * The predictions in one message from the backend (often none).
 * extra: fields to add, e.g. { latencyMs } for a face picture's round trip.
 */
export function predictionsFrom(message, extra = {}) {
  if (!message || typeof message !== "object") return [];
  if (message.type === "cognitive") {
    if (message.status !== "ok") return []; // calibrating, or no face in the last seconds
    const out = [];
    const alertness = probabilities(message.alertness, 100);
    const label = largest(alertness);
    if (label)
      out.push({
        source: "camera",
        model: "alertness",
        label,
        probs: alertness,
        modelVersion: MODEL_VERSION,
      });
    for (const [name, score] of Object.entries(message.engagement ?? {})) {
      const model = STATES[name] ?? String(name).toLowerCase();
      const level = levelOf(model, score);
      if (!level || score < 0 || score > 100) continue;
      out.push({
        source: "camera",
        model,
        label: level,
        modelScore: round(score, 1),
        modelVersion: MODEL_VERSION,
      });
    }
    return out;
  }
  if (message.type === "face_emotion") return emotion("camera", message, extra);
  if (message.type === "voice_emotion")
    return message.speech ? emotion("voice", message, {}) : [];
  if (message.type === "emotion_fused") {
    const out = emotion("fusion", message, {});
    if (out[0] && typeof message.confidence === "number")
      out[0].confidence = round(message.confidence, 4);
    return out;
  }
  return [];
}
