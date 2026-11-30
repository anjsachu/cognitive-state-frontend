// app/api/sessions/route.js
// POST /api/sessions — starts a session and returns its sessionId.

import { randomUUID } from "node:crypto";
import { getDb, COLLECTIONS } from "../../../lib/mongodb.js";
import { validateSessionStart } from "../../../lib/validate.js";
import { SCHEMA_VERSION } from "../../../lib/eventSchema.js";
import { readJson, ok, fail, serverError } from "../../../lib/http.js";

export async function POST(request) {
  const body = await readJson(request);
  const { errors, session } = validateSessionStart(body);
  if (errors.length > 0) return fail(400, errors);

  try {
    const db = await getDb();
    const now = new Date();
    const sessionId = randomUUID();

    // Create the participant the first time we see their code
    await db.collection(COLLECTIONS.participants).updateOne(
      { participantCode: session.participantCode },
      {
        $setOnInsert: {
          participantCode: session.participantCode,
          createdAt: now,
        },
        $set: { lastSeenAt: now, latestConsent: session.consent },
      },
      { upsert: true },
    );

    await db.collection(COLLECTIONS.sessions).insertOne({
      sessionId,
      ...session,
      schemaVersion: SCHEMA_VERSION,
      status: "active",
      serverStartedAt: now,
      endedAt: null,
      endReason: null,
      lastSeq: -1,
      eventCount: 0,
      duplicateCount: 0,
      rejectedCount: 0,
    });

    return ok({ sessionId, serverTime: now.toISOString() }, 201);
  } catch (err) {
    return serverError(err, "POST /api/sessions");
  }
}
