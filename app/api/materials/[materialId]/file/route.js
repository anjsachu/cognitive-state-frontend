// app/api/materials/[materialId]/file/route.js
// GET /api/materials/lecture-03/file — the PDF itself, for the viewer.

import { Readable } from "node:stream";
import {
  openMaterialFile,
  checkMaterialId,
} from "../../../../../lib/materials.js";
import { fail, serverError } from "../../../../../lib/http.js";

export async function GET(request, { params }) {
  const { materialId } = await params;
  if (!checkMaterialId(materialId)) return fail(404, "unknown material");

  try {
    const file = await openMaterialFile(materialId);
    if (!file) return fail(404, "unknown material");

    return new Response(Readable.toWeb(file.stream), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Length": String(file.sizeBytes),
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err) {
    return serverError(err, "GET /api/materials/[materialId]/file");
  }
}
