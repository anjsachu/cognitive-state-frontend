// app/api/events/route.js
// POST /api/events — receives a batch of events from the browser logger.
//
// Body: { sessionId: "...", events: [ { seq, t, type, ... }, ... ] }
// Reply: { ok, inserted, duplicates, rejected: [{ seq, error }], maxSeq }
//
// Safe to retry: the unique index on (sessionId, seq) turns a re-sent
// event into a "duplicate" instead of a second copy.

import { getDb, COLLECTIONS } from "../../../lib/mongodb.js";
import { cleanEvent } from "../../../lib/validate.js";
import { LIMITS } from "../../../lib/eventSchema.js";
import { readJson, ok, fail, serverError } from "../../../lib/http.js";

const DUPLICATE_KEY = 11000;

export async function POST(request) {
  const body = await readJson(request);
  if (
    !body ||
    typeof body.sessionId !== "string" ||
    !Array.isArray(body.events)
  ) {
    return fail(400, "body needs sessionId and an events array");
  }
  if (body.events.length > LIMITS.maxEventsPerBatch) {
    return fail(
      413,
      `send at most ${LIMITS.maxEventsPerBatch} events per batch`,
    );
  }
  if (body.events.length === 0) {
    return ok({ inserted: 0, duplicates: 0, rejected: [], maxSeq: -1 });
  }

  try {
    const db = await getDb();
    const sessions = db.collection(COLLECTIONS.sessions);

    const session = await sessions.findOne(
      { sessionId: body.sessionId },
      { projection: { participantCode: 1, consent: 1 } },
    );
    if (!session) return fail(404, "unknown session");

    const allowText = session.consent?.storeText === true;
    const receivedAt = new Date();
    const docs = [];
    const rejected = [];

    for (const raw of body.events) {
      const { event, error } = cleanEvent(raw, { allowText });
      if (error) {
        rejected.push({
          seq: Number.isInteger(raw?.seq) ? raw.seq : null,
          error,
        });
        continue;
      }
      docs.push({
        ...event,
        sessionId: body.sessionId,
        participantCode: session.participantCode, // makes deleting one person's data a single command
        receivedAt,
      });
    }

    let inserted = 0;
    let duplicates = 0;

    if (docs.length > 0) {
      try {
        // ordered: false = keep inserting the rest even if some are duplicates
        const result = await db
          .collection(COLLECTIONS.events)
          .insertMany(docs, { ordered: false });
        inserted = result.insertedCount;
      } catch (err) {
        const writeErrors = Array.isArray(err?.writeErrors)
          ? err.writeErrors
          : err?.writeErrors
            ? [err.writeErrors]
            : [];
        const onlyDuplicates =
          writeErrors.length > 0 &&
          writeErrors.every((e) => e.code === DUPLICATE_KEY);
        if (!onlyDuplicates) throw err;
        inserted = err.insertedCount ?? 0;
        duplicates = writeErrors.length;
      }
    }

    const maxSeq = docs.reduce((max, d) => Math.max(max, d.seq), -1);

    await sessions.updateOne(
      { sessionId: body.sessionId },
      {
        $max: { lastSeq: maxSeq },
        $inc: {
          eventCount: inserted,
          duplicateCount: duplicates,
          rejectedCount: rejected.length,
        },
        $set: { lastEventAt: receivedAt },
      },
    );

    if (rejected.length > 0) {
      console.warn(
        `[POST /api/events] ${rejected.length} event(s) rejected`,
        rejected.slice(0, 5),
      );
    }

    return ok({ inserted, duplicates, rejected, maxSeq });
  } catch (err) {
    return serverError(err, "POST /api/events");
  }
}
