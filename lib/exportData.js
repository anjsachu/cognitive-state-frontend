// lib/exportData.js
// What goes into each CSV file. One row per thing:
//   sessions.csv  one row per session (who, when, consent, device, counts)
//   events.csv    one row per recorded event, sorted by session and seq
//   pages.csv     one row per page of each lecture PDF, with its text
//   sections.csv  one row per section of each session's content map: where it starts and ends
//                 in the PDF, so reading.py can tell which sections were on screen, and which
//                 question of the session's quiz was made from it (for interventions.py)
//   camera.csv    the camera-feature dataset: one row per 20 s chunk of face measurements, packed
//                 and compressed (data: base64 of the gzip, see lib/cameraFeatures.js);
//                 analysis/camera.py turns it into one row per frame
//
// Events have one column per field in lib/eventSchema.js, so new fields
// show up in the export automatically. An empty cell means "not recorded".

import { getDb, COLLECTIONS } from "./mongodb.js";
import { FIELD_TYPES, CONTENT_FIELDS } from "./eventSchema.js";

// ----- sessions -----
export const SESSION_COLUMNS = [
  "sessionId",
  "participantCode",
  "materialId",
  "status",
  "endReason",
  "serverStartedAt",
  "endedAt",
  "clientStartEpochMs",
  "clientEndT",
  "consentLogging",
  "consentStoreText",
  "consentCamera",
  "consentMic",
  "consentCameraFeatures",
  "conditionAiBox",
  "conditionCheckInMinutes",
  "conditionStuckButton",
  "conditionCheckNotes",
  "conditionLessons",
  "conditionLessonHoldBack",
  "conditionLessonMinutes",
  "conditionLessonSource",
  "conditionMilestoneMinutes",
  "conditionBreaks",
  "conditionBreakMinutes",
  "conditionBreakSeconds",
  "conditionLessonSet",
  "keyboardType",
  "timerResolutionMs",
  "screenW",
  "screenH",
  "platform",
  "language",
  "userAgent",
  "appVersion",
  "schemaVersion",
  "eventCount",
  "duplicateCount",
  "rejectedCount",
  "lastSeq",
  "cameraFeatureChunks",
  "cameraFeatureFrames",
  "cameraFeatureBytes",
];

function sessionRow(s) {
  const c = s.consent ?? {};
  const d = s.device ?? {};
  return [
    s.sessionId,
    s.participantCode,
    s.materialId,
    s.status,
    s.endReason,
    s.serverStartedAt,
    s.endedAt,
    s.clientStartEpochMs,
    s.clientEndT,
    c.logging,
    c.storeText,
    c.camera,
    c.mic,
    c.cameraFeatures,
    s.conditions?.aiBox,
    s.conditions?.checkInMinutes,
    s.conditions?.stuckButton,
    s.conditions?.checkNotes,
    s.conditions?.lessons,
    s.conditions?.lessonHoldBack,
    s.conditions?.lessonMinutes,
    s.conditions?.lessonSource,
    s.conditions?.milestoneMinutes,
    s.conditions?.breaks,
    s.conditions?.breakMinutes,
    s.conditions?.breakSeconds,
    s.conditions?.lessonSet,
    d.keyboardType,
    d.timerResolutionMs,
    d.screenW,
    d.screenH,
    d.platform,
    d.language,
    d.userAgent,
    s.appVersion,
    s.schemaVersion,
    s.eventCount,
    s.duplicateCount,
    s.rejectedCount,
    s.lastSeq,
    s.cameraFeatureChunks,
    s.cameraFeatureFrames,
    s.cameraFeatureBytes,
  ];
}

export async function* sessionRows() {
  const db = await getDb();
  const cursor = db
    .collection(COLLECTIONS.sessions)
    .find({}, { projection: { _id: 0 } })
    .sort({ serverStartedAt: 1 });
  for await (const s of cursor) yield sessionRow(s);
}

// ----- events -----
export function eventColumns({ withText }) {
  const fields = Object.keys(FIELD_TYPES).filter(
    (f) => withText || !CONTENT_FIELDS.includes(f),
  );
  return ["sessionId", "participantCode", ...fields, "receivedAt"];
}

export async function* eventRows({ sessionId = null, withText }) {
  const columns = eventColumns({ withText });
  const db = await getDb();
  const filter = sessionId ? { sessionId } : {};
  const cursor = db
    .collection(COLLECTIONS.events)
    .find(filter, { projection: { _id: 0 } })
    .sort({ sessionId: 1, seq: 1 });
  for await (const e of cursor) yield columns.map((column) => e[column]);
}

// ----- lecture pages -----
export const PAGE_COLUMNS = ["materialId", "title", "page", "text"];

export async function* pageRows() {
  const db = await getDb();
  const cursor = db
    .collection(COLLECTIONS.materials)
    .find({}, { projection: { _id: 0, materialId: 1, title: 1, pages: 1 } })
    .sort({ materialId: 1 });
  for await (const m of cursor) {
    for (const p of m.pages ?? [])
      yield [m.materialId, m.title, p.page, p.text];
  }
}

// ----- the sections of each session's content map -----
export const SECTION_COLUMNS = [
  "sessionId",
  "participantCode",
  "materialId",
  "mapVersion",
  "sectionId",
  "number",
  "title",
  "startPage",
  "startY",
  "endPage",
  "endY",
  "words",
  "quizQuestion",
];

// A question's text as the quiz and the content map both write it (the quiz drops leading # - *)
const plainQuestion = (text) =>
  String(text ?? "")
    .replace(/^[\s#*-]+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

// The number of the session's quiz question made from each section (from its quiz item), if any
function quizNumbers(session) {
  const numbers = new Map();
  const byText = new Map(
    (session.quiz?.questions ?? []).map((q, i) => [
      plainQuestion(q.text),
      i + 1,
    ]),
  );
  for (const section of session.contentMap?.sections ?? []) {
    const item = (section.items ?? []).find((it) => it.forQuiz);
    const number = item && byText.get(plainQuestion(item.question));
    if (number) numbers.set(section.id, number);
  }
  return numbers;
}

export async function* sectionRows() {
  const db = await getDb();
  const cursor = db
    .collection(COLLECTIONS.sessions)
    .find(
      {},
      {
        projection: {
          _id: 0,
          sessionId: 1,
          participantCode: 1,
          materialId: 1,
          contentMap: 1,
          quiz: 1,
        },
      },
    )
    .sort({ serverStartedAt: 1 });
  for await (const s of cursor) {
    const map = s.contentMap;
    const quiz = quizNumbers(s);
    for (const [i, section] of (map?.sections ?? []).entries()) {
      yield [
        s.sessionId,
        s.participantCode,
        s.materialId,
        map.version,
        section.id,
        i + 1,
        section.title,
        section.start.page,
        section.start.y,
        section.end.page,
        section.end.y,
        section.words,
        quiz.get(section.id),
      ];
    }
  }
}

// ----- the camera-feature dataset -----
export const CAMERA_COLUMNS = [
  "sessionId",
  "participantCode",
  "fromT",
  "toT",
  "frames",
  "faceFrames",
  "format",
  "bytes",
  "data",
];

// The stored bytes: a Buffer here, a BSON Binary when read from MongoDB
function bytesOf(data) {
  if (data instanceof Uint8Array) return data;
  if (data?.buffer instanceof Uint8Array && Number.isInteger(data.position))
    return data.buffer.subarray(0, data.position);
  return new Uint8Array(0);
}

export async function* cameraRows({ sessionId = null } = {}) {
  const db = await getDb();
  const filter = sessionId ? { sessionId } : {};
  const cursor = db
    .collection(COLLECTIONS.cameraFeatures)
    .find(filter, { projection: { _id: 0 } })
    .sort({ sessionId: 1, fromT: 1 });
  for await (const c of cursor) {
    yield [
      c.sessionId,
      c.participantCode,
      c.fromT,
      c.toT,
      c.frames,
      c.faceFrames,
      c.format,
      c.bytes,
      Buffer.from(bytesOf(c.data)).toString("base64"),
    ];
  }
}

// ----- list for the export page -----
export async function listSessions({ limit = 500 } = {}) {
  const db = await getDb();
  const sessions = db.collection(COLLECTIONS.sessions);
  const [list, total] = await Promise.all([
    sessions
      .find(
        {},
        {
          projection: {
            _id: 0,
            sessionId: 1,
            participantCode: 1,
            materialId: 1,
            status: 1,
            endReason: 1,
            serverStartedAt: 1,
            endedAt: 1,
            eventCount: 1,
            lastEventAt: 1,
            consent: 1,
            conditions: 1,
            cameraFeatureChunks: 1,
            cameraFeatureFrames: 1,
            cameraFeatureBytes: 1,
          },
        },
      )
      .sort({ serverStartedAt: -1 })
      .limit(limit)
      .toArray(),
    sessions.countDocuments({}),
  ]);
  return { sessions: list, total };
}
