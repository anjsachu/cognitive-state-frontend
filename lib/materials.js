import { GridFSBucket } from "mongodb";
import { extractText, getDocumentProxy } from "unpdf";
import { getDb, COLLECTIONS } from "./mongodb.js";

export const MAX_PDF_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_PDF_PAGES = 500;
const BUCKET_NAME = "materialFiles";
const MATERIAL_ID = /^[a-z0-9][a-z0-9-]{1,60}$/;

export function bucketFor(db) {
  return new GridFSBucket(db, { bucketName: BUCKET_NAME });
}

export function checkMaterialId(materialId) {
  return typeof materialId === "string" && MATERIAL_ID.test(materialId);
}

export function isPdf(bytes) {
  // Every PDF starts with "%PDF-"
  return (
    bytes.length > 5 && String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-"
  );
}

// Text of every page: [{ page: 1, text: "..." }, ...]
export async function extractPages(bytes) {
  const pdf = await getDocumentProxy(new Uint8Array(bytes)); // a copy: PDF.js may take over the buffer
  try {
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new Error(
        `The PDF has ${pdf.numPages} pages; the limit is ${MAX_PDF_PAGES}.`,
      );
    }
    const { text } = await extractText(pdf);
    return text.map((pageText, i) => ({ page: i + 1, text: pageText.trim() }));
  } finally {
    await pdf.destroy?.();
  }
}

// For now one section = one page. Its title is the first line of the page.
function sectionsFromPages(pages) {
  return pages.map(({ page, text }) => ({
    sectionId: `p${page}`,
    title: (text.split("\n").find((line) => line.trim()) ?? `Page ${page}`)
      .trim()
      .slice(0, 200),
    pages: [page],
    keyIdeas: [],
  }));
}

/**
 * Saves a PDF and its page texts. Replaces an existing material only when replace is true.
 * Returns the saved material (without page texts).
 */
export async function saveMaterial({
  materialId,
  title,
  fileName,
  bytes,
  replace,
}) {
  const db = await getDb();
  const materials = db.collection(COLLECTIONS.materials);

  const existing = await materials.findOne(
    { materialId },
    { projection: { fileId: 1 } },
  );
  if (existing && !replace) {
    const err = new Error(
      `A material called "${materialId}" already exists. Tick "replace" to overwrite it.`,
    );
    err.status = 409;
    throw err;
  }

  const pages = await extractPages(bytes);

  // Store the file itself
  const bucket = bucketFor(db);
  const upload = bucket.openUploadStream(`${materialId}.pdf`, {
    metadata: {
      materialId,
      contentType: "application/pdf",
      originalName: fileName ?? null,
    },
  });
  await new Promise((resolve, reject) => {
    upload.once("finish", resolve);
    upload.once("error", reject);
    upload.end(Buffer.from(bytes));
  });

  const now = new Date();
  const doc = {
    materialId,
    title,
    fileId: upload.id,
    fileName: fileName ?? null,
    sizeBytes: bytes.length,
    pageCount: pages.length,
    pages,
    sections: sectionsFromPages(pages),
    updatedAt: now,
  };

  await materials.updateOne(
    { materialId },
    { $set: doc, $setOnInsert: { createdAt: now } },
    { upsert: true },
  );

  // Remove the old file only after the new one is safely in place
  if (existing?.fileId) {
    await bucket.delete(existing.fileId).catch(() => {});
  }

  const { pages: _texts, fileId: _file, ...summary } = doc;
  return summary;
}

export async function listMaterials({ withPages = false } = {}) {
  const db = await getDb();
  const projection = withPages
    ? { _id: 0, fileId: 0 }
    : { _id: 0, materialId: 1, title: 1, pageCount: 1, updatedAt: 1 };
  return db
    .collection(COLLECTIONS.materials)
    .find({}, { projection })
    .sort({ title: 1 })
    .toArray();
}

// Returns { stream, sizeBytes } for the PDF file, or null if there is no such material
export async function openMaterialFile(materialId) {
  const db = await getDb();
  const material = await db
    .collection(COLLECTIONS.materials)
    .findOne({ materialId }, { projection: { fileId: 1, sizeBytes: 1 } });
  if (!material) return null;
  return {
    stream: bucketFor(db).openDownloadStream(material.fileId),
    sizeBytes: material.sizeBytes,
  };
}
