// lib/validate.js
// Checks everything the browser sends before it reaches the database.

import {
  EVENT_TYPES,
  TARGETS,
  KEY_CATEGORIES,
  PASTE_SOURCES,
  FIELD_TYPES,
  CONTENT_FIELDS,
  CONSENT_KEYS,
  OPTIONAL_CONSENT_KEYS,
  KEYBOARD_TYPES,
  LIMITS,
} from "./eventSchema.js";

const PARTICIPANT_CODE = /^P\d{3,4}$/; // P001 ... P9999

function hasType(value, expected) {
  if (expected === "integer") return Number.isInteger(value);
  if (expected === "number")
    return typeof value === "number" && Number.isFinite(value);
  return typeof value === expected;
}

function shortString(value, max = LIMITS.maxShortString) {
  return typeof value === "string" && value.length <= max ? value : undefined;
}

/**
 * Cleans one event.
 * - Keeps only the fields listed in FIELD_TYPES (so a raw letter can never be stored).
 * - Drops text fields when the participant did not agree to text storage.
 * Returns { event } or { error }.
 */
export function cleanEvent(raw, { allowText }) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "event is not an object" };
  }

  const event = {};
  for (const [field, expected] of Object.entries(FIELD_TYPES)) {
    const value = raw[field];
    if (value === undefined || value === null) continue;

    if (!hasType(value, expected)) {
      return { error: `field "${field}" should be ${expected}` };
    }

    if (CONTENT_FIELDS.includes(field)) {
      if (!allowText) continue; // no consent: drop the text, keep the rest of the event
      if (value.length > LIMITS.maxTextLength)
        return { error: `field "${field}" is too long` };
    } else if (expected === "string" && value.length > LIMITS.maxShortString) {
      return { error: `field "${field}" is too long` };
    }

    event[field] = value;
  }

  if (event.seq === undefined || event.seq < 0)
    return { error: "seq is missing or negative" };
  if (event.t === undefined || event.t < 0)
    return { error: "t is missing or negative" };
  if (!EVENT_TYPES.includes(event.type))
    return { error: `unknown type "${raw.type}"` };
  if (event.target !== undefined && !TARGETS.includes(event.target)) {
    return { error: `unknown target "${event.target}"` };
  }
  if (event.keyCat !== undefined && !KEY_CATEGORIES.includes(event.keyCat)) {
    return { error: `unknown keyCat "${event.keyCat}"` };
  }
  if (
    (event.type === "keydown" || event.type === "keyup") &&
    event.keyCat === undefined
  ) {
    return { error: "key events need keyCat" };
  }
  if (
    event.pasteSource !== undefined &&
    !PASTE_SOURCES.includes(event.pasteSource)
  ) {
    return { error: `unknown pasteSource "${event.pasteSource}"` };
  }

  return { event };
}

/**
 * Checks the body of POST /api/sessions.
 * Returns { errors: [] , session } — session is only set when there are no errors.
 */
export function validateSessionStart(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { errors: ["body must be a JSON object"] };
  }

  const errors = [];
  const {
    participantCode,
    materialId,
    consent,
    device,
    clientStartEpochMs,
    appVersion,
  } = body;

  if (
    typeof participantCode !== "string" ||
    !PARTICIPANT_CODE.test(participantCode)
  ) {
    errors.push("participantCode must look like P001");
  }

  if (materialId !== undefined && shortString(materialId, 100) === undefined) {
    errors.push("materialId must be a short string");
  }

  const cleanConsent = {};
  if (!consent || typeof consent !== "object") {
    errors.push("consent is required");
  } else {
    for (const key of CONSENT_KEYS) {
      if (typeof consent[key] !== "boolean")
        errors.push(`consent.${key} must be true or false`);
      else cleanConsent[key] = consent[key];
    }
    for (const key of OPTIONAL_CONSENT_KEYS) {
      if (consent[key] === undefined) cleanConsent[key] = false;
      else if (typeof consent[key] !== "boolean")
        errors.push(`consent.${key} must be true or false`);
      else cleanConsent[key] = consent[key];
    }
    if (consent.logging !== true)
      errors.push("consent.logging must be true to start a session");
    if (cleanConsent.cameraFeatures && consent.camera !== true)
      cleanConsent.cameraFeatures = false; // only with the camera
  }

  if (!hasType(clientStartEpochMs, "number")) {
    errors.push(
      "clientStartEpochMs must be a number (Date.now() in the browser)",
    );
  }

  const d = device && typeof device === "object" ? device : {};
  const cleanDevice = {
    userAgent: shortString(d.userAgent, 400) ?? null,
    platform: shortString(d.platform, 100) ?? null,
    language: shortString(d.language, 20) ?? null,
    screenW: Number.isInteger(d.screenW) ? d.screenW : null,
    screenH: Number.isInteger(d.screenH) ? d.screenH : null,
    keyboardType: KEYBOARD_TYPES.includes(d.keyboardType)
      ? d.keyboardType
      : "unknown",
    timerResolutionMs: hasType(d.timerResolutionMs, "number")
      ? d.timerResolutionMs
      : null,
  };

  if (errors.length > 0) return { errors };

  return {
    errors: [],
    session: {
      participantCode,
      materialId: materialId ?? null,
      consent: cleanConsent,
      device: cleanDevice,
      clientStartEpochMs,
      appVersion: shortString(appVersion, 40) ?? null,
    },
  };
}
