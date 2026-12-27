import { NextResponse } from "next/server";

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
