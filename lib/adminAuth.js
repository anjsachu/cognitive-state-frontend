import { timingSafeEqual } from "node:crypto";
import { fail } from "./http.js";

// Returns null when everything is fine, or a reply to send back instead.
export function requireAdmin(request) {
  const expected = process.env.ADMIN_TOKEN;
  if (!expected)
    return fail(
      503,
      "Admin pages are off. Set ADMIN_TOKEN in .env.local and restart.",
    );

  const given =
    request.headers.get("x-admin-token") ??
    new URL(request.url).searchParams.get("token") ??
    "";
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  const ok = a.length === b.length && timingSafeEqual(a, b);

  return ok ? null : fail(401, "Wrong or missing admin token");
}
