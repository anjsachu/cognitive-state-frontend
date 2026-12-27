let reader = null;

export function setNotesReader(fn) {
  reader = fn;
}

export function getNotesText() {
  return reader ? reader() : null;
}
