import { getDb, COLLECTIONS } from "./mongodb.js";

export const STALE_AFTER_HOURS = 3;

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

export async function deleteSession(sessionId) {
  const db = await getDb();
  const sessions = db.collection(COLLECTIONS.sessions);
  const session = await sessions.findOne(
    { sessionId },
    { projection: { _id: 0, participantCode: 1 } },
  );
  if (!session) return null;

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
