// lib/materials.js
// Learning materials (PDFs): stored in MongoDB with GridFS, plus the text of every page and
// every line of text with where it sits on its page, so the app can tell which part of the
// lecture is on screen (and the content map can say where each section starts and ends).
//
//   pages: [{ page: 1, text: "...", lines: [[y, size, "text of the line"], ...] }]
//     y     where the line sits: 0 = top of the page, 1 = bottom (the same on screen at any zoom)
//     size  its font size (headings are usually bigger)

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

const round3 = (n) => Math.round(n * 1000) / 1000;

// The lines of one page, top to bottom: [[y, size, text], ...]
// PDF.js gives pieces of text with their position; pieces at the same height form a line.
export async function pageLines(page) {
  const { height } = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  const pieces = items
    .filter((item) => typeof item.str === "string" && item.str.trim())
    .map((item) => ({
      x: item.transform[4],
      y: item.transform[5], // from the bottom of the page
      size: Math.abs(item.transform[3]) || item.height || 10,
      width: item.width ?? 0,
      str: item.str,
    }))
    .sort((a, b) => b.y - a.y || a.x - b.x);

  const lines = [];
  for (const piece of pieces) {
    const line = lines.at(-1);
    if (
      line &&
      Math.abs(line.y - piece.y) <=
        Math.max(2, Math.min(line.size, piece.size) * 0.4)
    ) {
      line.pieces.push(piece);
      line.size = Math.max(line.size, piece.size);
    } else {
      lines.push({ y: piece.y, size: piece.size, pieces: [piece] });
    }
  }

  return lines.map((line) => {
    const parts = line.pieces.sort((a, b) => a.x - b.x);
    let text = "";
    let end = null;
    for (const part of parts) {
      const gap = end === null ? 0 : part.x - end;
      if (
        text &&
        gap > line.size * 0.15 &&
        !text.endsWith(" ") &&
        !part.str.startsWith(" ")
      )
        text += " ";
      text += part.str;
      end = part.x + part.width;
    }
    const top = 1 - (line.y + line.size * 0.8) / height; // the top of the line
    return [
      round3(Math.min(1, Math.max(0, top))),
      Math.round(line.size * 10) / 10,
      text.replace(/\s+/g, " ").trim(),
    ];
  });
}

// Text and lines of every page: [{ page: 1, text: "...", lines: [[y, size, text], ...] }, ...]
export async function extractPages(bytes) {
  const pdf = await getDocumentProxy(new Uint8Array(bytes)); // a copy: PDF.js may take over the buffer
  try {
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new Error(
        `The PDF has ${pdf.numPages} pages; the limit is ${MAX_PDF_PAGES}.`,
      );
    }
    const { text } = await extractText(pdf);
    const pages = [];
    for (let i = 0; i < pdf.numPages; i++) {
      const lines = await pageLines(await pdf.getPage(i + 1));
      pages.push({ page: i + 1, text: (text[i] ?? "").trim(), lines });
    }
    return pages;
  } finally {
    await pdf.destroy?.();
  }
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
    contentMap: null, // made afterwards (lib/contentMap.js): a new file needs a new map
    quiz: null,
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

// withPages: everything for the Researcher tools (page texts, content map, quiz), except the line
// positions, which only the app itself needs.
// Without: what the session set-up may show, with only the size of the content map and quiz
// (never their questions or answers: a participant sees that screen).
export async function listMaterials({ withPages = false } = {}) {
  const db = await getDb();
  const projection = withPages
    ? { _id: 0, fileId: 0 }
    : {
        _id: 0,
        materialId: 1,
        title: 1,
        pageCount: 1,
        updatedAt: 1,
        contentMap: 1,
        quiz: 1,
      };
  const list = await db
    .collection(COLLECTIONS.materials)
    .find({}, { projection })
    .sort({ title: 1 })
    .toArray();
  if (withPages) {
    return list.map((m) => ({
      ...m,
      pages: (m.pages ?? []).map(({ page, text, lines }) => ({
        page,
        text,
        hasLines: Boolean(lines?.length),
      })),
    }));
  }
  return list.map(({ contentMap, quiz, ...m }) => ({
    ...m,
    mapSections: contentMap?.sections?.length ?? 0,
    quizQuestions: quiz?.questions?.length ?? 0,
  }));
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
