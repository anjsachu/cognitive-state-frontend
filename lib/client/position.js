// lib/client/position.js
// Where in the lecture the learner is right now: the PDF page on screen (set by the PDF viewer)
// and the section of the content map in the middle of the screen (set by Reading.js).
// The notes, the AI box, the check-ins and the attention estimate read it, so their events
// record the page and section the learner was looking at.

let currentPage = null;
let currentSection = null;

export function setCurrentPage(page) {
  currentPage = page;
}

export function getCurrentPage() {
  return currentPage;
}

export function setCurrentSection(sectionId) {
  currentSection = sectionId;
}

export function getCurrentSection() {
  return currentSection;
}

// Adds the PDF page and the section on screen to an event's fields, where there are any
export function withPage(fields) {
  const result = currentPage ? { ...fields, page: currentPage } : { ...fields };
  if (currentSection) result.sectionId = currentSection;
  return result;
}
