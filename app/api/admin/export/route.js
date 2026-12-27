import { requireAdmin } from "../../../../lib/adminAuth.js";
import { csvResponse } from "../../../../lib/csv.js";
import {
  SESSION_COLUMNS,
  sessionRows,
  eventColumns,
  eventRows,
  PAGE_COLUMNS,
  pageRows,
  SECTION_COLUMNS,
  sectionRows,
  CAMERA_COLUMNS,
  cameraRows,
} from "../../../../lib/exportData.js";
import { fail, serverError } from "../../../../lib/http.js";

const today = () => new Date().toISOString().slice(0, 10);

export async function GET(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const params = new URL(request.url).searchParams;
  const what = params.get("what");
  const withText = params.get("text") !== "no";
  const sessionId = params.get("sessionId");
  if (sessionId !== null && !/^[0-9a-f-]{36}$/.test(sessionId))
    return fail(400, "sessionId looks wrong");

  try {
    if (what === "sessions") {
      return csvResponse(
        `sessions-${today()}.csv`,
        SESSION_COLUMNS,
        sessionRows(),
      );
    }
    if (what === "events") {
      const name = sessionId ? `events-${sessionId}` : `events-${today()}`;
      const suffix = withText ? "" : "-notext";
      return csvResponse(
        `${name}${suffix}.csv`,
        eventColumns({ withText }),
        eventRows({ sessionId, withText }),
      );
    }
    if (what === "pages") {
      return csvResponse(`pages-${today()}.csv`, PAGE_COLUMNS, pageRows());
    }
    if (what === "sections") {
      return csvResponse(
        `sections-${today()}.csv`,
        SECTION_COLUMNS,
        sectionRows(),
      );
    }
    if (what === "camera") {
      const name = sessionId ? `camera-${sessionId}` : `camera-${today()}`;
      return csvResponse(
        `${name}.csv`,
        CAMERA_COLUMNS,
        cameraRows({ sessionId }),
      );
    }
    return fail(
      400,
      "Add ?what=sessions, ?what=events, ?what=pages, ?what=sections or ?what=camera",
    );
  } catch (err) {
    return serverError(err, "GET /api/admin/export");
  }
}
