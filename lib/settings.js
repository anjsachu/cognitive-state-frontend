// lib/settings.js
// Study settings, changed under Researcher tools → Settings without restarting the app.
// Stored as one document in the "settings" collection.
//
//   showAiBox        show the AI question box next to the notes
//   showTestTools    show the testing strip (event counts, test buttons) on the study page
//   checkInMinutes   ask the check-in questions about every N minutes (0 = never)
//   showStuckButton  show the "I'm stuck" button in the top bar

import { getDb, COLLECTIONS } from "./mongodb.js";

export const DEFAULT_SETTINGS = {
  showAiBox: true,
  showTestTools: true,
  checkInMinutes: 5,
  showStuckButton: true,
};

// Allowed range for each number setting
const NUMBER_RANGES = {
  checkInMinutes: [0, 30],
};

const DOC_ID = "study";

export async function getSettings() {
  const db = await getDb();
  const doc = await db
    .collection(COLLECTIONS.settings)
    .findOne({ _id: DOC_ID });
  const settings = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (doc && typeof doc[key] === typeof DEFAULT_SETTINGS[key])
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
