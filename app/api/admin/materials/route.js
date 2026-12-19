// app/api/admin/materials/route.js
// Researcher only (needs ADMIN_TOKEN).
//
//   GET  /api/admin/materials  → all materials, with the text found on each page and the knowledge test
//   POST /api/admin/materials  → upload a PDF (multipart form: file, title, materialId, replace)
//   PUT  /api/admin/materials  → save a lecture's knowledge test: { materialId, quiz: "the test as text" }
//                                (an empty text removes the test; see lib/quiz.js for how it is written)
//
// A session keeps a copy of the test as it was when the session started, so changing a test
// only affects sessions started afterwards.

import { requireAdmin } from "../../../../lib/adminAuth.js";
import {
  saveMaterial,
  listMaterials,
  checkMaterialId,
  isPdf,
  MAX_PDF_BYTES,
} from "../../../../lib/materials.js";
import {
  parseQuiz,
  quizVersion,
  MAX_TEXT_LENGTH,
} from "../../../../lib/quiz.js";
import { getDb, COLLECTIONS } from "../../../../lib/mongodb.js";
import { readJson, ok, fail, serverError } from "../../../../lib/http.js";

export async function GET(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    return ok({ materials: await listMaterials({ withPages: true }) });
  } catch (err) {
    return serverError(err, "GET /api/admin/materials");
  }
}

export async function POST(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  let form;
  try {
    form = await request.formData();
  } catch {
    return fail(400, "Send the upload as a form with a file");
  }

  const file = form.get("file");
  const title = String(form.get("title") ?? "").trim();
  const materialId = String(form.get("materialId") ?? "").trim();
  const replace = form.get("replace") === "true";

  const errors = [];
  if (!file || typeof file === "string") errors.push("Choose a PDF file");
  else if (file.size > MAX_PDF_BYTES)
    errors.push(
      `The file is too big (limit ${MAX_PDF_BYTES / 1024 / 1024} MB)`,
    );
  if (!title || title.length > 200)
    errors.push("Give the material a title (up to 200 characters)");
  if (!checkMaterialId(materialId)) {
    errors.push(
      "The ID may only use lowercase letters, digits and dashes, e.g. lecture-03",
    );
  }
  if (errors.length > 0) return fail(400, errors);

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!isPdf(bytes)) return fail(400, "That file is not a PDF");

  try {
    const material = await saveMaterial({
      materialId,
      title,
      fileName: file.name,
      bytes,
      replace,
    });
    return ok({ material }, 201);
  } catch (err) {
    if (err.status === 409) return fail(409, err.message);
    if (/pages; the limit/.test(err.message)) return fail(400, err.message);
    if (/Invalid PDF|password/i.test(err.message))
      return fail(400, `Could not read the PDF: ${err.message}`);
    return serverError(err, "POST /api/admin/materials");
  }
}

export async function PUT(request) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const body = await readJson(request);
  const materialId = body?.materialId;
  const source = typeof body?.quiz === "string" ? body.quiz.trim() : null;
  if (!checkMaterialId(materialId)) return fail(400, "materialId is required");
  if (source === null)
    return fail(400, "quiz must be the test as text (empty to remove it)");
  if (source.length > MAX_TEXT_LENGTH)
    return fail(
      400,
      `The test is too long (at most ${MAX_TEXT_LENGTH} characters)`,
    );

  const { questions, errors } = parseQuiz(source);
  if (errors.length > 0) return fail(400, errors);

  const quiz = questions.length
    ? {
        version: quizVersion(questions),
        source,
        questions,
        updatedAt: new Date(),
      }
    : null;

  try {
    const db = await getDb();
    const result = await db
      .collection(COLLECTIONS.materials)
      .updateOne({ materialId }, { $set: { quiz } });
    if (result.matchedCount === 0)
      return fail(404, `There is no lecture "${materialId}"`);
    return ok({
      quiz: quiz && {
        version: quiz.version,
        count: questions.length,
        updatedAt: quiz.updatedAt,
      },
    });
  } catch (err) {
    return serverError(err, "PUT /api/admin/materials");
  }
}
