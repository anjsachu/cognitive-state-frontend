"use client";

import { useEffect, useMemo, useState } from "react";

export const emotionLabels = [
  "angry",
  "disgust",
  "fear",
  "happy",
  "sad",
  "surprise",
  "neutral",
];

export const emotionData = {
  face: {
    angry: 3,
    disgust: 1,
    fear: 4,
    happy: 18,
    sad: 6,
    surprise: 8,
    neutral: 60,
  },
  voice: {
    angry: 4,
    disgust: 2,
    fear: 8,
    happy: 12,
    sad: 7,
    surprise: 5,
    neutral: 62,
  },
  combined: {
    angry: 3,
    disgust: 1,
    fear: 5,
    happy: 16,
    sad: 6,
    surprise: 7,
    neutral: 62,
  },
};

export const interventionLog = [
  {
    time: "14:32:18",
    trigger: "Drowsiness above 70% for 30 s",
    action: "Assistant suggested a break",
  },
  {
    time: "14:25:04",
    trigger: "Gaze away from screen for 45 s",
    action: "Assistant offered a recap",
  },
  {
    time: "14:11:42",
    trigger: "Repeated confusion signals",
    action: "Explanation simplified",
  },
];

export const timelineEvents = {
  blinks: [32, 61, 89, 124, 151, 176, 211, 244, 286, 314, 351],
  speech: [
    { start: 42, end: 70 },
    { start: 132, end: 180 },
    { start: 268, end: 307 },
  ],
  emotions: [
    { start: 0, end: 100, label: "neutral" },
    { start: 100, end: 176, label: "confused" },
    { start: 176, end: 260, label: "neutral" },
    { start: 260, end: 320, label: "frustrated" },
    { start: 320, end: 360, label: "neutral" },
  ],
  interventions: [
    { second: 180, note: "Explanation simplified" },
    { second: 314, note: "Break suggested" },
  ],
  markers: [
    { second: 95, note: "Started complex section" },
    { second: 242, note: "Researcher noted posture shift" },
  ],
};

export const assistantTranscript = [
  {
    role: "assistant",
    text: "How are you finding the material so far?",
    time: "14:18",
  },
  {
    role: "participant",
    text: "The diagram helped, but I am still unsure about the last step.",
    time: "14:19",
  },
  {
    role: "assistant",
    text: "Let’s take that step slowly. The signal first enters through the dendrites.",
    time: "14:19",
  },
];

export const lessonContent = {
  eyebrow: "MODULE 04 · NEUROSCIENCE",
  title: "How neurons communicate",
  intro:
    "Neurons transmit information using electrical and chemical signals. This coordinated process allows the nervous system to respond to the world with remarkable speed.",
  section: "From electrical impulse to chemical signal",
  body: "When an action potential reaches the end of an axon, it causes neurotransmitters to be released into the synaptic gap. These molecules bind to receptors on the next neuron, continuing the message.",
  figureCaption: "Figure 4.2 — Signal transmission across a chemical synapse",
};

const initialHistory = Array.from({ length: 60 }, (_, index) => ({
  second: index,
  time: `00:${String(index).padStart(2, "0")}`,
  focus: Math.round(78 + Math.sin(index / 6) * 7 + Math.cos(index / 3) * 2),
  drowsiness: Math.round(28 + Math.sin(index / 8 + 1) * 9),
  frustration: Math.round(22 + Math.cos(index / 7) * 8),
  eyeOpenness: Math.round(72 + Math.sin(index / 4) * 9),
  headPitch: Number((-2.4 + Math.sin(index / 5) * 2.1).toFixed(1)),
  headYaw: Number((4.8 + Math.cos(index / 7) * 3.2).toFixed(1)),
  headRoll: Number((-0.8 + Math.sin(index / 8) * 1.7).toFixed(1)),
}));

export const initialSnapshot = {
  elapsed: 0,
  focus: 84,
  drowsiness: 31,
  frustration: 24,
  trackingConfidence: 96.4,
  speaking: true,
  speakingRate: 126,
  pitch: 184,
  loudness: -18.4,
  pauseRatio: 21,
  blinksPerMinute: 17,
  eyeOpenness: 76,
  eyesClosed: 4.2,
  gazeOnScreen: 89,
  headPitch: -2.4,
  headYaw: 4.8,
  headRoll: -0.8,
  yawnCount: 1,
  nodCount: 4,
  frameRate: 30,
  latency: 42,
  lighting: 86,
  faceDetected: true,
  history: initialHistory,
};

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const jitter = (value, amount, min, max, seed) =>
  clamp(
    value +
      Math.sin(seed * 1.73) * amount +
      Math.cos(seed * 0.47) * amount * 0.35,
    min,
    max,
  );

export function getStateStatus(value, inverse = false) {
  if (inverse) return value < 48 ? "Alert" : value < 68 ? "Watch" : "Normal";
  return value > 70 ? "Alert" : value > 48 ? "Watch" : "Normal";
}

export function useResearchMockData(running) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setSnapshot((previous) => {
        const second = previous.elapsed + 1;
        const focus = Math.round(jitter(previous.focus, 2.2, 48, 96, second));
        const drowsiness = Math.round(
          jitter(previous.drowsiness, 1.8, 9, 78, second + 4),
        );
        const frustration = Math.round(
          jitter(previous.frustration, 1.4, 8, 66, second + 9),
        );
        const eyeOpenness = Math.round(
          jitter(previous.eyeOpenness, 4, 38, 94, second + 2),
        );
        const point = {
          second,
          time: `${String(Math.floor(second / 60)).padStart(2, "0")}:${String(second % 60).padStart(2, "0")}`,
          focus,
          drowsiness,
          frustration,
          eyeOpenness,
          headPitch: Number(
            jitter(previous.headPitch, 0.4, -12, 12, second).toFixed(1),
          ),
          headYaw: Number(
            jitter(previous.headYaw, 0.6, -15, 15, second + 3).toFixed(1),
          ),
          headRoll: Number(
            jitter(previous.headRoll, 0.3, -8, 8, second + 5).toFixed(1),
          ),
        };
        return {
          ...previous,
          elapsed: second,
          focus,
          drowsiness,
          frustration,
          eyeOpenness,
          trackingConfidence: jitter(96, 0.8, 91, 99, second),
          speaking: second % 17 < 11,
          speakingRate: Math.round(jitter(126, 4, 98, 154, second)),
          pitch: Math.round(jitter(184, 8, 142, 226, second)),
          loudness: Number(jitter(-18.4, 1.2, -35, -9, second).toFixed(1)),
          pauseRatio: Math.round(jitter(21, 2, 8, 42, second)),
          blinksPerMinute: Math.round(jitter(17, 1, 10, 28, second)),
          eyesClosed: Number(jitter(4.2, 0.5, 0, 18, second).toFixed(1)),
          gazeOnScreen: Math.round(jitter(89, 1.3, 61, 98, second)),
          headPitch: Number(jitter(-2.4, 0.4, -12, 12, second).toFixed(1)),
          headYaw: Number(jitter(4.8, 0.6, -15, 15, second + 3).toFixed(1)),
          headRoll: Number(jitter(-0.8, 0.3, -8, 8, second + 5).toFixed(1)),
          frameRate: second % 9 === 0 ? 29 : 30,
          latency: Math.round(jitter(42, 3, 24, 86, second)),
          lighting: Math.round(jitter(86, 1, 70, 96, second)),
          history: [...previous.history.slice(-59), point],
        };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [running]);

  const fullTimeline = useMemo(
    () =>
      Array.from({ length: 361 }, (_, index) => ({
        second: index,
        time: `${String(Math.floor(index / 60)).padStart(2, "0")}:${String(index % 60).padStart(2, "0")}`,
        focus: Math.round(
          76 + Math.sin(index / 31) * 11 + Math.cos(index / 13) * 5,
        ),
        drowsiness: Math.round(33 + Math.sin(index / 44 + 2) * 16),
        frustration: Math.round(26 + Math.cos(index / 38) * 13),
        eyeOpenness: Math.round(74 + Math.sin(index / 7) * 10),
        headPitch: Number((-2.4 + Math.sin(index / 14) * 3.1).toFixed(1)),
        headYaw: Number((4.8 + Math.cos(index / 17) * 4.2).toFixed(1)),
        headRoll: Number((-0.8 + Math.sin(index / 20) * 2.1).toFixed(1)),
      })),
    [],
  );

  return { snapshot, fullTimeline, setSnapshot };
}
