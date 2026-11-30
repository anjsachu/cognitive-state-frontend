// app/api/admin/sessions/route.js
// Researcher only (needs ADMIN_TOKEN). The newest 500 sessions, for the export page.

import { requireAdmin } from "../../../../lib/adminAuth.js";
import { listSessions } from "../../../../lib/exportData.js";
import { ok, serverError } from "../../../../lib/http.js";

export async function GET(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    return ok(await listSessions());
  } catch (err) {
    return serverError(err, "GET /api/admin/sessions");
  }
}
