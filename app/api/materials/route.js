import { connection } from "next/server";
import { listMaterials } from "../../../lib/materials.js";
import { ok, serverError } from "../../../lib/http.js";

export async function GET() {
  await connection();

  try {
    return ok({ materials: await listMaterials() });
  } catch (err) {
    return serverError(err, "GET /api/materials");
  }
}
