// lib/client/notes.js
// The notes as they are right now, for the parts of the app that read them without being the
// notes box (components/study/NotesCheck.js). The notes box (NotesEditor.js) sets the reader.

let reader = null;

export function setNotesReader(fn) {
  reader = fn;
}

// The notes' text, or null while there is no notes box
export function getNotesText() {
  return reader ? reader() : null;
}
