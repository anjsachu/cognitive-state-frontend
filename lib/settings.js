// lib/settings.js
// Study settings, changed under Researcher tools → Settings without restarting the app.
// Stored as one document in the "settings" collection.
//
//   showAiBox        show the AI question box next to the notes
//   showTestTools    show the testing strip (event counts, test buttons) on the study page
//   checkInMinutes   ask the check-in questions about every N minutes (0 = never)
//   showStuckButton  show the "I'm stuck" button in the top bar
//   checkNotes       let the AI check the notes against the lecture (components/study/NotesCheck.js);
//                    off: the notes are still placed in sections and checked for copying
//   lessons          offer micro-lessons when a learner seems to need help (components/study/Lessons.js)
//   lessonHoldBack   per cent of those moments held back by chance, for comparison (0 to 100;
//                    100 = record the moments only, show nothing except after "I'm stuck")
//   lessonMinutes    at least this many minutes between two such moments
//   lessonSource     where the confused and disengaged moments come from:
//                      text    only the text side (the AI's labels of the learner's questions); the
//                              camera's estimates are still recorded but trigger nothing
//                      camera  the camera when it is on (as before), otherwise the text
//   milestoneMinutes a milestone moment after this many minutes without any lesson moment (0 = only
//                    when a section has been read and the learner moves on)
//   breaks           offer a short break when the learner seems tired (components/study/Lessons.js)
//   breakMinutes     also a break moment after this many minutes without one, like Pomodoro (0 = never)
//   breakSeconds     how long a break is

import { getDb, COLLECTIONS } from "./mongodb.js";

export const DEFAULT_SETTINGS = {
  showAiBox: true,
  showTestTools: true,
  checkInMinutes: 5,
  showStuckButton: true,
  checkNotes: true,
  lessons: true,
  lessonHoldBack: 50,
  lessonMinutes: 4,
  lessonSource: "text",
  milestoneMinutes: 8,
  breaks: false,
  breakMinutes: 0,
  breakSeconds: 60,
};

// Allowed range for each number setting
const NUMBER_RANGES = {
  checkInMinutes: [0, 30],
  lessonHoldBack: [0, 100],
  lessonMinutes: [1, 30],
  milestoneMinutes: [0, 30],
  breakMinutes: [0, 60],
  breakSeconds: [30, 300],
};

// Allowed values for each choice setting
export const CHOICES = {
  lessonSource: ["text", "camera"],
};

const DOC_ID = "study";

export async function getSettings() {
  const db = await getDb();
  const doc = await db
    .collection(COLLECTIONS.settings)
    .findOne({ _id: DOC_ID });
  const settings = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (!doc || typeof doc[key] !== typeof DEFAULT_SETTINGS[key]) continue;
    if (CHOICES[key] && !CHOICES[key].includes(doc[key])) continue;
    settings[key] = doc[key];
  }
  return settings;
}

// Checks what the researcher tools sent. Returns { errors, changes }.
export function checkSettings(input) {
  const errors = [];
  const changes = {};
  if (input === null || typeof input !== "object")
    return { errors: ["Send the settings as JSON"], changes };

  for (const [key, defaultValue] of Object.entries(DEFAULT_SETTINGS)) {
    if (!(key in input)) continue;
    const value = input[key];

    if (typeof defaultValue === "boolean") {
      if (typeof value !== "boolean")
        errors.push(`${key} must be true or false`);
      else changes[key] = value;
    } else if (CHOICES[key]) {
      if (!CHOICES[key].includes(value))
        errors.push(`${key} must be one of ${CHOICES[key].join(", ")}`);
      else changes[key] = value;
    } else {
      const [min, max] = NUMBER_RANGES[key];
      if (!Number.isInteger(value) || value < min || value > max) {
        errors.push(`${key} must be a whole number from ${min} to ${max}`);
      } else {
        changes[key] = value;
      }
    }
  }
  return { errors, changes };
}

export async function saveSettings(changes) {
  const db = await getDb();
  await db
    .collection(COLLECTIONS.settings)
    .updateOne(
      { _id: DOC_ID },
      { $set: { ...changes, updatedAt: new Date() } },
      { upsert: true },
    );
  return getSettings();
}
