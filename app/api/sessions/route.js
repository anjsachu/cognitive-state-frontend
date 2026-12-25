// app/api/sessions/route.js
// POST /api/sessions — starts a session and returns its sessionId.
// Only a researcher can start one: the request needs the admin token (x-admin-token header).
// If the lecture has a knowledge test and a content map, the session keeps a copy of both
// (see app/api/quiz/route.js and lib/contentMap.js).

import { randomUUID } from "node:crypto";
import { getDb, COLLECTIONS } from "../../../lib/mongodb.js";
import { validateSessionStart } from "../../../lib/validate.js";
import { SCHEMA_VERSION } from "../../../lib/eventSchema.js";
import { getSettings } from "../../../lib/settings.js";
import { LESSON_SET } from "../../../lib/lessons.js";
import { requireAdmin } from "../../../lib/adminAuth.js";
import { aiStatus } from "../../../lib/ai.js";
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
      checkNotes: settings.checkNotes,
      lessons: settings.lessons,
      lessonHoldBack: settings.lessonHoldBack,
      lessonMinutes: settings.lessonMinutes,
      lessonSource: settings.lessonSource,
      milestoneMinutes: settings.milestoneMinutes,
      breaks: settings.breaks,
      breakMinutes: settings.breakMinutes,
      breakSeconds: settings.breakSeconds,
      lessonSet: LESSON_SET, // which lesson kinds this app version has (lib/lessons.js)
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

    // The lecture's knowledge test and content map as they are now: the session keeps this copy,
    // so a test or map changed later can't mix up this session's data (see lib/quiz.js, lib/contentMap.js)
    const material =
      session.materialId && session.materialId !== "none"
        ? await db
            .collection(COLLECTIONS.materials)
            .findOne(
              { materialId: session.materialId },
              { projection: { quiz: 1, contentMap: 1 } },
            )
        : null;
    const quiz = material?.quiz?.questions?.length
      ? { version: material.quiz.version, questions: material.quiz.questions }
      : null;
    const contentMap = material?.contentMap?.sections?.length
      ? material.contentMap
      : null;

    await db.collection(COLLECTIONS.sessions).insertOne({
      sessionId,
      ...session,
      quiz,
      contentMap,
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
        ui: {
          testTools: settings.showTestTools,
          aiTestMode: !aiStatus().connected,
        },
      },
      201,
    );
  } catch (err) {
    return serverError(err, "POST /api/sessions");
  }
}
