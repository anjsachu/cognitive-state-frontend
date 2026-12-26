// app/api/admin/sessions/route.js
// Researcher only (needs ADMIN_TOKEN).
//
//   GET    /api/admin/sessions                        the newest 500 sessions
//                                                    (first ends sessions left open for hours)
//   DELETE /api/admin/sessions?sessionId=...         delete one session, its events and its camera data
//   DELETE /api/admin/sessions?participantCode=P001  delete everything about one participant

import { requireAdmin } from "../../../../lib/adminAuth.js";
import { listSessions } from "../../../../lib/exportData.js";
import {
  endStaleSessions,
  deleteSession,
  deleteParticipant,
} from "../../../../lib/adminData.js";
import { ok, fail, serverError } from "../../../../lib/http.js";

const SESSION_ID = /^[0-9a-f-]{36}$/;
const PARTICIPANT_CODE = /^P\d{3,4}$/;

export async function GET(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const timedOut = await endStaleSessions();
    return ok({ ...(await listSessions()), timedOut });
  } catch (err) {
    return serverError(err, "GET /api/admin/sessions");
  }
}

export async function DELETE(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const params = new URL(request.url).searchParams;
  const sessionId = params.get("sessionId");
  const participantCode = params.get("participantCode");

  try {
    if (sessionId) {
      if (!SESSION_ID.test(sessionId))
        return fail(400, "sessionId looks wrong");
      const deleted = await deleteSession(sessionId);
      return deleted ? ok({ deleted }) : fail(404, "No session with this id");
    }
    if (participantCode) {
      if (!PARTICIPANT_CODE.test(participantCode))
        return fail(400, "Participant codes look like P001");
      const deleted = await deleteParticipant(participantCode);
      return deleted
        ? ok({ deleted })
        : fail(404, `Nothing stored for ${participantCode}`);
    }
    return fail(400, "Add ?sessionId=... or ?participantCode=...");
  } catch (err) {
    return serverError(err, "DELETE /api/admin/sessions");
  }
}
