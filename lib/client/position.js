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

export function withPage(fields) {
  const result = currentPage ? { ...fields, page: currentPage } : { ...fields };
  if (currentSection) result.sectionId = currentSection;
  return result;
}
