export function toMaterialId(title) {
  return String(title ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 61)
    .replace(/-+$/g, "");
}

export function sessionMaterialId(title) {
  const base = (toMaterialId(title) || "lecture")
    .slice(0, 54)
    .replace(/-+$/g, "");
  const random = Math.random().toString(36).slice(2, 7).padEnd(5, "0");
  return `${base}-${random}`;
}

export function titleFromFileName(name) {
  return String(name ?? "")
    .replace(/\.pdf$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}
