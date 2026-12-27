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

const NUMBER_RANGES = {
  checkInMinutes: [0, 30],
  lessonHoldBack: [0, 100],
  lessonMinutes: [1, 30],
  milestoneMinutes: [0, 30],
  breakMinutes: [0, 60],
  breakSeconds: [30, 300],
};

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
