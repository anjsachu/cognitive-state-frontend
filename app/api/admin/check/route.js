// app/api/admin/check/route.js
// Researcher-only page to look inside the database from the browser.
//
//   List recent sessions:
//     http://localhost:3000/api/admin/check?token=YOUR_ADMIN_TOKEN
//
//   Check one session:
//     http://localhost:3000/api/admin/check?token=YOUR_ADMIN_TOKEN&sessionId=...
//
// The token can also be sent as an "x-admin-token" header instead of in the address.

import { requireAdmin } from "../../../../lib/adminAuth.js";
import { getDb, COLLECTIONS } from "../../../../lib/mongodb.js";
import { checkSession } from "../../../../lib/sessionChecks.js";
import { ok, fail, serverError } from "../../../../lib/http.js";

export async function GET(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const sessionId = new URL(request.url).searchParams.get("sessionId");

  try {
    const db = await getDb();
    const sessions = db.collection(COLLECTIONS.sessions);

    if (!sessionId) {
      const recent = await sessions
        .find(
          {},
          {
            projection: {
              _id: 0,
              sessionId: 1,
              participantCode: 1,
              status: 1,
              serverStartedAt: 1,
              eventCount: 1,
            },
          },
        )
        .sort({ serverStartedAt: -1 })
        .limit(20)
        .toArray();
      return ok({ sessions: recent });
    }

    const session = await sessions.findOne(
      { sessionId },
      { projection: { _id: 0 } },
    );
    if (!session) return fail(404, "unknown session");

    const events = await db
      .collection(COLLECTIONS.events)
      .find({ sessionId }, { projection: { _id: 0 } })
      .sort({ seq: 1 })
      .toArray();

    const camera = await db
      .collection(COLLECTIONS.cameraFeatures)
      .find({ sessionId }, { projection: { _id: 0, frames: 1 } })
      .toArray();

    return ok(checkSession(session, events, camera));
  } catch (err) {
    return serverError(err, "GET /api/admin/check");
  }
}
