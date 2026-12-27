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
