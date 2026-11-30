// lib/client/keyCategory.js
// Turns a key press into a category. The actual key is never stored.

const NAVIGATION = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);
const MODIFIERS = new Set([
  "Shift",
  "Control",
  "Alt",
  "AltGraph",
  "Meta",
  "CapsLock",
  "Fn",
  "OS",
]);

/**
 * @param e  a KeyboardEvent
 * @returns one of KEY_CATEGORIES in lib/eventSchema.js
 */
export function keyCategory(e) {
  const key = e.key;

  // Typing through an input method (accents, Chinese, Japanese ...): the key says nothing useful
  if (
    e.isComposing ||
    key === "Process" ||
    key === "Dead" ||
    key === "Unidentified"
  )
    return "other";

  if (key === "Backspace") return "backspace";
  if (key === "Delete") return "delete";
  if (key === "Enter") return "enter";
  if (key === "Tab") return "tab";
  if (key === " " || key === "Spacebar") return "space";
  if (NAVIGATION.has(key)) return "arrow";
  if (MODIFIERS.has(key)) return "modifier";

  if (typeof key === "string" && [...key].length === 1) {
    if (/\p{L}/u.test(key)) return "letter";
    if (/\p{N}/u.test(key)) return "digit";
    return "punctuation";
  }

  return "other"; // F-keys, Escape, media keys ...
}
