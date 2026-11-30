// lib/eventSchema.js
// One shared definition of what an event is.
// The browser logger and the API both import this file, so they always agree.

export const SCHEMA_VERSION = 1;

// Where on the page the event happened
export const TARGETS = ["notes", "ai", "pdf", "page"];

// Keys are only ever stored as a category, never as the actual letter
export const KEY_CATEGORIES = [
  "letter",
  "digit",
  "space",
  "punctuation",
  "backspace",
  "delete",
  "enter",
  "tab",
  "arrow",
  "modifier",
  "other",
];

export const EVENT_TYPES = [
  // typing and editing
  "keydown",
  "keyup",
  "edit",
  "paste",
  "copy",
  "cut",
  "selection",
  // page-level behaviour
  "focus",
  "visibility",
  "mouse",
  "scroll",
  // PDF viewer
  "pdf_page",
  "pdf_zoom",
  // camera and mic switched on or off
  "modality",
  // full text of the notes every 30 s (only with consent)
  "snapshot",
  // check-ins and the "I'm stuck" button
  "probe_shown",
  "probe_answer",
  "stuck",
  // AI chat
  "ai_question",
  "ai_answer_shown",
  // free marker, e.g. "block_start"
  "marker",
];

// Where pasted text came from
export const PASTE_SOURCES = ["pdf", "ai", "notes", "outside"];

// Every field an event may carry, and its type.
// Anything not listed here is dropped by the server.
export const FIELD_TYPES = {
  seq: "integer", // 0, 1, 2 ... per session, so gaps show up
  t: "number", // ms since the session started (browser clock)
  type: "string",
  target: "string",

  // keys
  keyCat: "string",
  repeat: "boolean", // key held down and auto-repeating
  composing: "boolean", // typed through an input method (e.g. accents, Asian scripts)

  // edits
  inputType: "string", // the browser's own edit type, e.g. insertText, deleteContentBackward
  added: "integer",
  removed: "integer",
  caret: "integer",
  selLen: "integer",
  docLen: "integer",
  pasteSource: "string",

  // PDF and scrolling
  page: "integer",
  pageCount: "integer",
  scrollFrac: "number", // 0 = top, 1 = bottom
  zoom: "number",

  // focus and mouse
  visible: "boolean",
  focused: "boolean",
  mouseDist: "number", // pixels moved in the last second
  clicks: "integer",

  // camera and mic
  camera: "boolean",
  mic: "boolean",

  // check-ins
  probeId: "string",
  state: "string",
  effort: "integer",
  responseMs: "number",

  // AI chat and markers
  chatId: "string",
  label: "string",

  // Content fields: stored ONLY if the participant agreed to text storage
  insertedText: "string",
  deletedText: "string",
  text: "string",
};

export const CONTENT_FIELDS = ["insertedText", "deletedText", "text"];

export const CONSENT_KEYS = ["logging", "storeText", "camera", "mic"];

export const KEYBOARD_TYPES = ["laptop", "external", "unknown"];

export const LIMITS = {
  maxEventsPerBatch: 2000,
  maxTextLength: 200000, // one full notes snapshot
  maxShortString: 200,
};
