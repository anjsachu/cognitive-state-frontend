// lib/exportData.js
// What goes into each CSV file. One row per thing:
//   sessions.csv  one row per session (who, when, consent, device, counts)
//   events.csv    one row per recorded event, sorted by session and seq
//   pages.csv     one row per page of each lecture PDF, with its text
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
  "conditionAiBox",
  "conditionCheckInMinutes",
  "conditionStuckButton",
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
    s.conditions?.aiBox,
    s.conditions?.checkInMinutes,
    s.conditions?.stuckButton,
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
