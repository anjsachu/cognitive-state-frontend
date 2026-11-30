// lib/client/clipboardTracker.js
// Remembers what was last copied on our page and where it came from,
// so a paste into the notes can be labelled "pdf", "ai", "notes" or "outside".
//
// Mark each area of the page with data-log-target, e.g.
//   <div data-log-target="pdf">…</div>
//   <textarea data-log-target="notes" />

import { PASTE_SOURCES } from "../eventSchema.js";

let lastCopy = null; // { text, source }
let users = 0;

// Compare texts loosely: PDFs often have odd line breaks, double spaces and
// ligatures (e.g. "ﬁ" for "fi"), and the clipboard can change them a little.
const normalize = (text) =>
  (text ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();

function sourceOf(node) {
  const element = node?.nodeType === 1 ? node : node?.parentElement;
  const source = element?.closest?.("[data-log-target]")?.dataset.logTarget;
  return PASTE_SOURCES.includes(source) ? source : "outside";
}

function selectedText(e) {
  const el = e.target;
  if (el && (el.tagName === "TEXTAREA" || el.tagName === "INPUT")) {
    return el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0);
  }
  return document.getSelection()?.toString() ?? "";
}

function onCopy(e) {
  const text = normalize(selectedText(e));
  if (text) lastCopy = { text, source: sourceOf(e.target) };
}

// Start listening. Returns a function that stops listening.
export function startClipboardTracking() {
  if (users === 0) {
    document.addEventListener("copy", onCopy, true);
    document.addEventListener("cut", onCopy, true);
  }
  users += 1;
  return () => {
    users -= 1;
    if (users === 0) {
      document.removeEventListener("copy", onCopy, true);
      document.removeEventListener("cut", onCopy, true);
    }
  };
}

// Where did this pasted text come from?
export function pasteSourceOf(pastedText) {
  if (lastCopy && normalize(pastedText) === lastCopy.text)
    return lastCopy.source;
  return "outside";
}
