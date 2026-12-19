// app/api/admin/materials/map/route.js
// Researcher only (needs ADMIN_TOKEN). The content map of a lecture (see lib/contentMap.js).
//
//   POST   /api/admin/materials/map  { materialId }          → makes the map and the quiz from it
//                                                             (replaces both; takes up to a minute or two)
//   DELETE /api/admin/materials/map  { materialId, itemId }  → removes one item from the map
//
// Sessions keep a copy of the map and the quiz as they were when they started, so changes here
// only affect sessions started afterwards.

import { requireAdmin } from "../../../../../lib/adminAuth.js";
import { checkMaterialId } from "../../../../../lib/materials.js";
import { makeContentMap, mapSummary } from "../../../../../lib/contentMap.js";
import { AiError } from "../../../../../lib/ai.js";
import { getDb, COLLECTIONS } from "../../../../../lib/mongodb.js";
import { readJson, ok, fail, serverError } from "../../../../../lib/http.js";

export const maxDuration = 300; // seconds, where the host limits how long a request may take

export async function POST(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const body = await readJson(request);
  const materialId = body?.materialId;
  if (!checkMaterialId(materialId)) return fail(400, "materialId is required");

  try {
    const db = await getDb();
    const materials = db.collection(COLLECTIONS.materials);
    const material = await materials.findOne(
      { materialId },
      { projection: { title: 1, pages: 1 } },
    );
    if (!material) return fail(404, `There is no lecture "${materialId}"`);
    if (!material.pages?.some((p) => p.lines?.length)) {
      return fail(
        409,
        "This PDF was uploaded before line positions were stored. Upload it again (tick Replace) first.",
      );
    }

    const { contentMap, quiz } = await makeContentMap({
      title: material.title,
      pages: material.pages,
    });
    await materials.updateOne({ materialId }, { $set: { contentMap, quiz } });
    return ok({
      contentMap,
      summary: mapSummary(contentMap),
      quiz: quiz && { version: quiz.version, count: quiz.questions.length },
    });
  } catch (err) {
    if (err instanceof AiError) {
      console.warn(`[content map] ${err.detail}`);
      return fail(err.status, `${err.message} (${err.detail})`);
    }
    if (err.status) return fail(err.status, err.message);
    return serverError(err, "POST /api/admin/materials/map");
  }
}

export async function DELETE(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const body = await readJson(request);
  const materialId = body?.materialId;
  const itemId = body?.itemId;
  if (!checkMaterialId(materialId)) return fail(400, "materialId is required");
  if (typeof itemId !== "string" || !itemId)
    return fail(400, "itemId is required");

  try {
    const db = await getDb();
    const materials = db.collection(COLLECTIONS.materials);
    const material = await materials.findOne(
      { materialId },
      { projection: { contentMap: 1 } },
    );
    if (!material?.contentMap)
      return fail(404, "This lecture has no content map");
    const item = material.contentMap.sections
      .flatMap((s) => s.items)
      .find((i) => i.id === itemId);
    if (!item) return fail(404, `There is no item "${itemId}"`);
    if (item.forQuiz)
      return fail(
        409,
        "This question is in the quiz. Change the quiz instead (Knowledge test).",
      );

    const contentMap = {
      ...material.contentMap,
      sections: material.contentMap.sections.map((s) => ({
        ...s,
        items: s.items.filter((i) => i.id !== itemId),
      })),
      removed: (material.contentMap.removed ?? 0) + 1,
    };
    await materials.updateOne({ materialId }, { $set: { contentMap } });
    return ok({ summary: mapSummary(contentMap) });
  } catch (err) {
    return serverError(err, "DELETE /api/admin/materials/map");
  }
}
