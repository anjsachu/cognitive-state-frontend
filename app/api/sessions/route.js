// app/api/sessions/route.js
// POST /api/sessions — starts a session and returns its sessionId.
// Only a researcher can start one: the request needs the admin token (x-admin-token header).

import { randomUUID } from "node:crypto";
import { getDb, COLLECTIONS } from "../../../lib/mongodb.js";
import { validateSessionStart } from "../../../lib/validate.js";
import { SCHEMA_VERSION } from "../../../lib/eventSchema.js";
import { getSettings } from "../../../lib/settings.js";
import { requireAdmin } from "../../../lib/adminAuth.js";
import { readJson, ok, fail, serverError } from "../../../lib/http.js";

export async function POST(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const body = await readJson(request);
  const { errors, session } = validateSessionStart(body);
  if (errors.length > 0) return fail(400, errors);

  try {
    const settings = await getSettings();
    const db = await getDb();
    const now = new Date();
    const sessionId = randomUUID();

    // What this participant sees. Stored with the session, so the analysis knows it later.
    const conditions = {
      aiBox: settings.showAiBox,
      checkInMinutes: settings.checkInMinutes,
      stuckButton: settings.showStuckButton,
    };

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
      conditions,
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

    return ok(
      {
        sessionId,
        serverTime: now.toISOString(),
        conditions,
        ui: { testTools: settings.showTestTools },
      },
      201,
    );
  } catch (err) {
    return serverError(err, "POST /api/sessions");
  }
}
