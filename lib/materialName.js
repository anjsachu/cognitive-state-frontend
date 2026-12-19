// lib/materialName.js
// A lecture's ID from its title, used in the browser (Researcher tools and session set-up).
//   "Lecture 3: Memory & Sleep" → "lecture-3-memory-sleep"
// IDs may only use lowercase letters, digits and dashes (see checkMaterialId in lib/materials.js).

export function toMaterialId(title) {
  return String(title ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // accents
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 61)
    .replace(/-+$/g, "");
}

// For a PDF uploaded for one session: the ID from the title plus a short random part, so two
// uploads with the same title never replace each other
export function sessionMaterialId(title) {
  const base = (toMaterialId(title) || "lecture")
    .slice(0, 54)
    .replace(/-+$/g, "");
  const random = Math.random().toString(36).slice(2, 7).padEnd(5, "0");
  return `${base}-${random}`;
}

// "Gradient_Descent-v2.pdf" → "Gradient Descent v2"
export function titleFromFileName(name) {
  return String(name ?? "")
    .replace(/\.pdf$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}
