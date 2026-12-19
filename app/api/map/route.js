// app/api/map/route.js
// GET /api/map?sessionId=...  → the sections of the session's content map, for following which
// part of the lecture is on screen (components/study/Reading.js):
//   { sections: [{ id, title, start: { page, y }, end: { page, y }, words }] | null, version }
// Only where each section is, never its items: they hold the quiz's answers.
// The session's own copy of the map is used (made when it started, see app/api/sessions/route.js).

import { connection } from "next/server";
import { getDb, COLLECTIONS } from "../../../lib/mongodb.js";
import { ok, fail, serverError } from "../../../lib/http.js";

export async function GET(request) {
  await connection();
  const sessionId = new URL(request.url).searchParams.get("sessionId");
  if (!sessionId || sessionId.length > 100)
    return fail(400, "sessionId is required");

  try {
    const db = await getDb();
    const session = await db
      .collection(COLLECTIONS.sessions)
      .findOne({ sessionId }, { projection: { status: 1, contentMap: 1 } });
    if (!session) return fail(404, "unknown session");
    if (session.status !== "active") return fail(409, "This session has ended");
    const map = session.contentMap;
    return ok({
      version: map?.version ?? null,
      sections: map?.sections?.length
        ? map.sections.map(({ id, title, start, end, words }) => ({
            id,
            title,
            start,
            end,
            words,
          }))
        : null,
    });
  } catch (err) {
    return serverError(err, "GET /api/map");
  }
}
