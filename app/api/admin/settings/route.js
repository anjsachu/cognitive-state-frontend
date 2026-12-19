// app/api/admin/settings/route.js
// Researcher only (needs ADMIN_TOKEN).
//
//   GET /api/admin/settings   → { settings, ai: { connected, model } }
//   PUT /api/admin/settings   body: any of { showAiBox, showTestTools, checkInMinutes, showStuckButton }
//                             → { settings }

import { requireAdmin } from "../../../../lib/adminAuth.js";
import {
  getSettings,
  checkSettings,
  saveSettings,
} from "../../../../lib/settings.js";
import { aiStatus } from "../../../../lib/ai.js";
import { readJson, ok, fail, serverError } from "../../../../lib/http.js";

export async function GET(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    return ok({ settings: await getSettings(), ai: aiStatus() });
  } catch (err) {
    return serverError(err, "GET /api/admin/settings");
  }
}

export async function PUT(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const { errors, changes } = checkSettings(await readJson(request));
  if (errors.length > 0) return fail(400, errors);

  try {
    return ok({ settings: await saveSettings(changes) });
  } catch (err) {
    return serverError(err, "PUT /api/admin/settings");
  }
}
