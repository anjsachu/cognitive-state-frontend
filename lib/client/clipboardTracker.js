import { PASTE_SOURCES } from "../eventSchema.js";

let lastCopy = null;
let users = 0;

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

export function pasteSourceOf(pastedText) {
  if (lastCopy && normalize(pastedText) === lastCopy.text)
    return lastCopy.source;
  return "outside";
}
