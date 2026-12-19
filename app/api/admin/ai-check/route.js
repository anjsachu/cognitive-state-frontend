// app/api/admin/ai-check/route.js
// Researcher only (needs ADMIN_TOKEN).
//
//   POST /api/admin/ai-check  → sends one tiny request to the AI service
//                               { model, reply, ms } or an error that says what to fix

import { requireAdmin } from "../../../../lib/adminAuth.js";
import { checkAi, AiError } from "../../../../lib/ai.js";
import { ok, fail, serverError } from "../../../../lib/http.js";

export async function POST(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    return ok(await checkAi());
  } catch (err) {
    if (err instanceof AiError)
      return fail(err.status === 400 ? 400 : 502, err.detail);
    return serverError(err, "POST /api/admin/ai-check");
  }
}
