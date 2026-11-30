// lib/http.js
// Small helpers shared by the API routes.

import { NextResponse } from "next/server";

// Reads the body as text first, so it also works for navigator.sendBeacon,
// which may not send a JSON content type.
export async function readJson(request) {
  try {
    const raw = await request.text();
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function ok(data, status = 200) {
  return NextResponse.json({ ok: true, ...data }, { status });
}

export function fail(status, errors) {
  const list = Array.isArray(errors) ? errors : [errors];
  return NextResponse.json({ ok: false, errors: list }, { status });
}

export function serverError(err, where) {
  console.error(`[${where}]`, err);
  return fail(500, "Server error. Check the server log.");
}
