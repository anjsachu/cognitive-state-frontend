// lib/adminData.js
// Researcher actions on stored data: ending forgotten sessions and deleting data.

import { getDb, COLLECTIONS } from "./mongodb.js";

// A session with no new events for this long is ended automatically ("timeout")
export const STALE_AFTER_HOURS = 3;

/**
 * Ends sessions that were left open, e.g. because the tab was closed without "End session".
 * Their end time is the moment of their last event. Returns how many were ended.
 */
export async function endStaleSessions() {
  const db = await getDb();
  const sessions = db.collection(COLLECTIONS.sessions);
  const cutoff = Date.now() - STALE_AFTER_HOURS * 60 * 60 * 1000;

  const active = await sessions
    .find(
      { status: "active" },
      {
        projection: {
          _id: 0,
          sessionId: 1,
          lastEventAt: 1,
          serverStartedAt: 1,
        },
      },
    )
    .toArray();

  let ended = 0;
  for (const s of active) {
    const lastActivity = s.lastEventAt ?? s.serverStartedAt;
    if (new Date(lastActivity).getTime() > cutoff) continue;
    const result = await sessions.updateOne(
      { sessionId: s.sessionId, status: "active" },
      {
        $set: { status: "ended", endReason: "timeout", endedAt: lastActivity },
      },
    );
    ended += result.matchedCount ?? 0;
  }
  return ended;
}

/**
 * Deletes one session, all its events and its camera data. If the participant has no sessions left,
 * their participant record goes too. Returns null if there is no such session.
 */
export async function deleteSession(sessionId) {
  const db = await getDb();
  const sessions = db.collection(COLLECTIONS.sessions);
  const session = await sessions.findOne(
    { sessionId },
    { projection: { _id: 0, participantCode: 1 } },
  );
  if (!session) return null;

  // Events and camera data first: if something fails halfway, deleting again finishes the job
  const events = await db
    .collection(COLLECTIONS.events)
    .deleteMany({ sessionId });
  const camera = await db
    .collection(COLLECTIONS.cameraFeatures)
    .deleteMany({ sessionId });
  await sessions.deleteOne({ sessionId });

  const left = await sessions.countDocuments({
    participantCode: session.participantCode,
  });
  if (left === 0) {
    await db
      .collection(COLLECTIONS.participants)
      .deleteOne({ participantCode: session.participantCode });
  }
  return {
    participantCode: session.participantCode,
    sessions: 1,
    events: events.deletedCount,
    cameraChunks: camera.deletedCount,
  };
}

/**
 * Deletes everything stored about one participant (e.g. when they withdraw):
 * all their sessions, all their events, their camera data and their participant record.
 * Returns null if nothing was found.
 */
export async function deleteParticipant(participantCode) {
  const db = await getDb();
  const events = await db
    .collection(COLLECTIONS.events)
    .deleteMany({ participantCode });
  const camera = await db
    .collection(COLLECTIONS.cameraFeatures)
    .deleteMany({ participantCode });
  const sessions = await db
    .collection(COLLECTIONS.sessions)
    .deleteMany({ participantCode });
  const participant = await db
    .collection(COLLECTIONS.participants)
    .deleteOne({ participantCode });

  if (
    events.deletedCount +
      camera.deletedCount +
      sessions.deletedCount +
      participant.deletedCount ===
    0
  )
    return null;
  return {
    participantCode,
    sessions: sessions.deletedCount,
    events: events.deletedCount,
    cameraChunks: camera.deletedCount,
  };
}
