// lib/client/textDiff.js
// Finds what changed between two versions of a text.
//
//   diffText("hello world", "hello brave world")
//   → { at: 6, removedText: "", insertedText: "brave " }
//
// Replaying it always gives the new text back:
//   before.slice(0, at) + insertedText + before.slice(at + removedText.length) === after

export function diffText(before, after) {
  const shorter = Math.min(before.length, after.length);

  let start = 0;
  while (
    start < shorter &&
    before.charCodeAt(start) === after.charCodeAt(start)
  )
    start++;

  let endBefore = before.length;
  let endAfter = after.length;
  while (
    endBefore > start &&
    endAfter > start &&
    before.charCodeAt(endBefore - 1) === after.charCodeAt(endAfter - 1)
  ) {
    endBefore--;
    endAfter--;
  }

  return {
    at: start,
    removedText: before.slice(start, endBefore),
    insertedText: after.slice(start, endAfter),
  };
}
