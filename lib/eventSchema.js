export const SCHEMA_VERSION = 1;

export const TARGETS = ["notes", "ai", "pdf", "page"];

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
  "keydown",
  "keyup",
  "edit",
  "paste",
  "copy",
  "cut",
  "selection",

  "focus",
  "visibility",
  "mouse",
  "scroll",

  "pdf_page",
  "pdf_zoom",

  "view",

  "section",

  "modality",

  "snapshot",

  "notes_check",

  "lesson",

  "probe_shown",
  "probe_answer",
  "stuck",

  "attention",

  "model_state",

  "questionnaire",

  "quiz",

  "ai_question",
  "ai_answer_shown",

  "marker",
];

export const PASTE_SOURCES = ["pdf", "ai", "notes", "outside"];

export const FIELD_TYPES = {
  seq: "integer",
  t: "number",
  type: "string",
  target: "string",

  keyCat: "string",
  repeat: "boolean",
  composing: "boolean",

  inputType: "string",
  added: "integer",
  removed: "integer",
  caret: "integer",
  selLen: "integer",
  docLen: "integer",
  pasteSource: "string",

  page: "integer",
  pageCount: "integer",
  scrollFrac: "number",
  zoom: "number",

  fromPage: "integer",
  fromY: "number",
  toPage: "integer",
  toY: "number",

  sectionId: "string",
  returned: "boolean",

  writingShare: "number",
  notesShare: "number",

  noteId: "string",
  verdict: "string",
  typedSectionId: "string",
  placedBy: "string",
  match: "number",
  words: "integer",
  copiedShare: "number",
  notePieces: "integer",
  sectionsCovered: "integer",
  keyIdeasCovered: "integer",
  keyIdeasTotal: "integer",
  notesWrong: "integer",
  notesPartly: "integer",

  lessonId: "string",
  trigger: "string",
  triggerSource: "string",
  decision: "string",
  probability: "number",
  itemId: "string",
  itemKind: "string",
  itemIds: "string",
  outcome: "string",
  lessonAnswer: "integer",
  recapAnswers: "string",
  breakMs: "number",

  visible: "boolean",
  focused: "boolean",
  mouseDist: "number",
  clicks: "integer",

  camera: "boolean",
  mic: "boolean",

  probeId: "string",
  sleepiness: "integer",
  engagement: "integer",
  boredom: "integer",
  confusion: "integer",
  frustration: "integer",
  emotion: "string",
  responseMs: "number",

  state: "string",
  effort: "integer",

  source: "string",
  model: "string",
  basis: "string",
  confidence: "number",
  probs: "string",
  modelScore: "number",
  modelVersion: "string",

  ageRange: "string",
  gender: "string",
  lectureInFirstLanguage: "boolean",
  typingStyle: "string",
  typingHours: "string",
  priorKnowledge: "integer",
  interest: "integer",
  sleepHours: "string",
  glasses: "boolean",
  difficulty: "integer",
  disturbed: "integer",
  interrupted: "boolean",

  quizVersion: "string",
  score: "integer",
  total: "integer",
  dontKnow: "integer",
  quizAnswers: "string",

  chatId: "string",
  label: "string",

  insertedText: "string",
  deletedText: "string",
  text: "string",
  checkReason: "string",
};

export const CONTENT_FIELDS = [
  "insertedText",
  "deletedText",
  "text",
  "checkReason",
];

export const CONSENT_KEYS = ["logging", "storeText", "camera", "mic"];

export const OPTIONAL_CONSENT_KEYS = ["cameraFeatures"];

export const KEYBOARD_TYPES = ["laptop", "external", "unknown"];

export const LIMITS = {
  maxEventsPerBatch: 2000,
  maxTextLength: 200000,
  maxShortString: 200,
};
