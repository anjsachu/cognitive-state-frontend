// app/api/sessions/end/route.js
// POST /api/sessions/end — marks a session as finished.
// Also works with navigator.sendBeacon when the tab closes.

import { getDb, COLLECTIONS } from "../../../../lib/mongodb.js";
import { readJson, ok, fail, serverError } from "../../../../lib/http.js";

const END_REASONS = ["completed", "tab_closed", "withdrawn", "timeout"];

export async function POST(request) {
  const body = await readJson(request);
  if (!body || typeof body.sessionId !== "string") {
    return fail(400, "body needs a sessionId");
  }

  const reason = END_REASONS.includes(body.reason) ? body.reason : "unknown";
  const clientEndT =
    typeof body.t === "number" && Number.isFinite(body.t) ? body.t : null;

  try {
    const db = await getDb();
    const sessions = db.collection(COLLECTIONS.sessions);

    const result = await sessions.updateOne(
      { sessionId: body.sessionId, status: "active" },
      {
        $set: {
          status: "ended",
          endedAt: new Date(),
          endReason: reason,
          clientEndT,
        },
      },
    );

    if (result.matchedCount === 0) {
      const exists = await sessions.countDocuments(
        { sessionId: body.sessionId },
        { limit: 1 },
      );
      if (!exists) return fail(404, "unknown session");
      return ok({ alreadyEnded: true });
    }

    return ok({ ended: true });
  } catch (err) {
    return serverError(err, "POST /api/sessions/end");
  }
}
