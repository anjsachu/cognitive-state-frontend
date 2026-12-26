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
  // the part of the lecture on screen (fromPage/fromY to toPage/toY), when it changes, at most once a second
  "view",
  // the section in the middle of the screen changed (sectionId; returned = back to one already left)
  "section",
  // camera and mic switched on or off
  "modality",
  // full text of the notes every 30 s (only with consent)
  "snapshot",
  // the notes compared with the lecture (components/study/NotesCheck.js): label = piece (one new
  // piece of the notes: where it belongs, how much is copied, the AI's verdict) or summary
  "notes_check",
  // micro-lessons and breaks (components/study/Lessons.js): label = decision (shown or held back at
  // a moment that might need one) or response (what the learner did with a shown lesson or break)
  "lesson",
  // check-ins and the "I'm stuck" button
  "probe_shown",
  "probe_answer",
  "stuck",
  // live attention estimate (label = active | inactive | away), logged when it changes
  "attention",
  // a prediction of the camera or voice models or the text labels (see components/study/ModelStates.js),
  // or a change of the app's live state (source "live", see components/study/LiveState.js)
  "model_state",
  // the participant's answers about themselves (label = background) and at the end (label = end)
  "questionnaire",
  // the knowledge test before and after reading (label = pre | post | pre_skipped | post_skipped)
  "quiz",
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
  // what is on screen (view): from the top of the screen to its bottom, as page and position on
  // that page (0 = top of the page, 1 = bottom), the same at every zoom
  fromPage: "integer",
  fromY: "number",
  toPage: "integer",
  toY: "number",
  // the section of the content map (lib/contentMap.js) in the middle of the screen; also added to
  // questions, check-ins, attention changes and notes snapshots
  sectionId: "string",
  returned: "boolean", // section: back to a section that was left before

  // the notes check (notes_check events, see components/study/NotesCheck.js and lib/notesCheck.json)
  noteId: "string", // piece: an id made from the piece's text ("p" + 8 hex), the same text has the same id
  verdict: "string", // piece: correct | partly | wrong | unclear (the AI's judgement) | not_checked
  typedSectionId: "string", // piece: the section on screen when it was typed (sectionId: where it belongs)
  placedBy: "string", // piece: "words" (its words show its section: sectionId) or "screen" (they don't, e.g. notes in another language: judged against typedSectionId)
  match: "number", // piece: how much of its words (weighted by how special they are) its section has, 0 to 1
  words: "integer", // piece: its number of words
  copiedShare: "number", // piece: share of its words copied word for word from the lecture; summary: of all notes
  notePieces: "integer", // summary: pieces in the notes now
  sectionsCovered: "integer", // summary: sections with at least one piece
  keyIdeasCovered: "integer", // summary: key ideas of the content map the notes mention
  keyIdeasTotal: "integer", // summary: key ideas in the content map
  notesWrong: "integer", // summary: pieces in the notes now that the AI judged wrong
  notesPartly: "integer", // summary: ... partly correct

  // micro-lessons and breaks (lesson events, see components/study/Lessons.js and lib/lessons.js)
  lessonId: "string", // joins a decision with its response
  trigger: "string", // decision: stuck | wrong_note | confused | disengaged | milestone | break | test | break_test
  triggerSource: "string", // decision: what noticed the moment: button | notes | reading | timer | inactivity | text | camera | test
  decision: "string", // decision: show | hold (held back by chance)
  probability: "number", // decision: the chance it had of being shown (1 for stuck and the tests)
  itemId: "string", // the item of the content map shown (or that would have been shown); s3-recap, s3-gap, break
  itemKind: "string", // question | flashcard | explanation | example | recap | notes_gap | break
  itemIds: "string", // a recap's questions, e.g. "s3-q2;s1-q2" (decision and response)
  outcome: "string", // response: correct | wrong | knew | didnt_know | got_it | still_unclear | answered (recap) | will_add | not_needed (notes_gap) | took_break | skipped (break) | closed | interrupted | session_end
  lessonAnswer: "integer", // response to a check question: the option chosen (0 = the first as written in the content map)
  recapAnswers: "string", // response to a recap: per question "id:option chosen as written:1 right / 0 not", e.g. "s3-q2:1:1;s1-q2:0:0" (score and total below)
  breakMs: "number", // response to a break: how long it lasted, until "I'm back" or "Continue"

  // focus and mouse
  visible: "boolean",
  focused: "boolean",
  mouseDist: "number", // pixels moved in the last second
  clicks: "integer",

  // camera and mic
  camera: "boolean",
  mic: "boolean",

  // check-ins: the camera models' states
  probeId: "string",
  sleepiness: "integer", // 1 (extremely alert) to 9 (extremely sleepy), Karolinska Sleepiness Scale
  engagement: "integer", // 0 very low, 1 low, 2 high, 3 very high (as in DAiSEE)
  boredom: "integer",
  confusion: "integer",
  frustration: "integer",
  emotion: "string", // angry, disgust, fear, happy, sad, surprise or neutral (as the face and voice models)
  responseMs: "number", // also: how long a model took to predict
  // older check-ins (before the card asked the camera states): one feeling and mental effort 1-9.
  // effort is also the end questionnaire's mental effort (1-9).
  state: "string",
  effort: "integer",

  // camera and voice model predictions (model_state): the predicted class is in label
  source: "string", // camera | voice | fusion | text (AI labels of questions) | live (the app's live state)
  model: "string", // alertness | engagement | boredom | confusion | frustration | emotion
  basis: "string", // live state only: the source its value came from (or none)
  confidence: "number", // 0 to 1, how sure the model is of its label
  probs: "string", // every class with its probability, e.g. "alert:0.10;low_vigilant:0.08;drowsy:0.82"
  modelScore: "number", // the model's own 0-100 score, e.g. the engagement model's expected level (0 = lowest level)
  modelVersion: "string",

  // questionnaires (background at the start, end at the end; sleepiness and effort above are reused)
  ageRange: "string",
  gender: "string",
  lectureInFirstLanguage: "boolean",
  typingStyle: "string",
  typingHours: "string",
  priorKnowledge: "integer", // 1 (nothing) to 5 (a lot)
  interest: "integer", // 1 (not at all) to 5 (very)
  sleepHours: "string",
  glasses: "boolean",
  difficulty: "integer", // 1 (very easy) to 7 (very difficult)
  disturbed: "integer", // 1 (not at all) to 5 (very much): how much the check-ins disturbed
  interrupted: "boolean",

  // knowledge test (scored on the server, see lib/quiz.js); responseMs above is the time it took
  quizVersion: "string", // which version of the lecture's test
  score: "integer", // right answers (also a recap's, lesson events)
  total: "integer", // questions (also a recap's)
  dontKnow: "integer", // answered "I don't know"
  quizAnswers: "string", // per question: number, answer (a = first as written, dk = I don't know), 1 right / 0 not, e.g. "1:b:1;2:dk:0"

  // AI chat and markers
  chatId: "string",
  label: "string",

  // Content fields: stored ONLY if the participant agreed to text storage
  insertedText: "string",
  deletedText: "string",
  text: "string",
  checkReason: "string", // notes_check piece: the AI's reason for partly or wrong (it may quote the notes)
};

export const CONTENT_FIELDS = [
  "insertedText",
  "deletedText",
  "text",
  "checkReason",
];

export const CONSENT_KEYS = ["logging", "storeText", "camera", "mic"];
// Ticks added later: false when a page from before sends none. cameraFeatures: store the face
// measurements the camera models use (the camera-feature dataset, lib/cameraFeatures.js); only
// together with camera.
export const OPTIONAL_CONSENT_KEYS = ["cameraFeatures"];

export const KEYBOARD_TYPES = ["laptop", "external", "unknown"];

export const LIMITS = {
  maxEventsPerBatch: 2000,
  maxTextLength: 200000, // one full notes snapshot
  maxShortString: 200,
};
