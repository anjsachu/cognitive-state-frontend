// app/api/materials/route.js
// GET /api/materials — the materials a session can use (id, title, number of pages).

import { connection } from "next/server";
import { listMaterials } from "../../../lib/materials.js";
import { ok, serverError } from "../../../lib/http.js";

export async function GET() {
  await connection(); // always read fresh from the database, never at build time

  try {
    return ok({ materials: await listMaterials() });
  } catch (err) {
    return serverError(err, "GET /api/materials");
  }
}
