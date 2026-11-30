// lib/client/position.js
// Which PDF page is on screen right now. The PDF viewer sets it;
// the notes and the AI box read it, so every edit and question records
// the page the learner was looking at.

let currentPage = null;

export function setCurrentPage(page) {
  currentPage = page;
}

export function getCurrentPage() {
  return currentPage;
}

// Adds the PDF page on screen to an event's fields, if there is a PDF
export function withPage(fields) {
  return currentPage ? { ...fields, page: currentPage } : fields;
}
