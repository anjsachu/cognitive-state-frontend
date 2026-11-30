// lib/client/typingLogger.js
// Records how someone types in a text box. Used by the notes and by the
// AI question box, so both are recorded in exactly the same way:
// - every key press and release (category only, never the actual key)
// - every change to the text: what kind, where, how much was added and removed
//   (and the changed text itself, only with text consent)
// - pastes (with where the text came from), copies, cuts, selections, focus
// Edits and pastes also record which PDF page was on screen.
//
//   const typing = attachTypingLogger(box, { target: "notes", log, storeText, onEdit });
//   typing.getText()     the text as the logger knows it
//   typing.setText("")   call this when the page itself changes the box (e.g. clearing it after "Send")
//   typing.detach()      stop listening

import { keyCategory } from "./keyCategory.js";
import { diffText } from "./textDiff.js";
import { startClipboardTracking, pasteSourceOf } from "./clipboardTracker.js";
import { withPage } from "./position.js";

export function attachTypingLogger(box, { target, log, storeText, onEdit }) {
  const base = { target };
  let text = box.value; // the text before the next edit
  let selectionBefore = { start: 0, end: 0 };

  // ----- keys -----
  const onKeyDown = (e) =>
    log(
      "keydown",
      {
        ...base,
        keyCat: keyCategory(e),
        repeat: e.repeat,
        composing: e.isComposing,
      },
      e.timeStamp,
    );
  const onKeyUp = (e) =>
    log(
      "keyup",
      { ...base, keyCat: keyCategory(e), composing: e.isComposing },
      e.timeStamp,
    );

  // ----- edits -----
  const onBeforeInput = () => {
    selectionBefore = { start: box.selectionStart, end: box.selectionEnd };
  };
  const onInput = (e) => {
    const after = box.value;
    const { at, removedText, insertedText } = diffText(text, after);
    text = after;

    const fields = withPage({
      ...base,
      inputType: e.inputType || "unknown",
      added: insertedText.length,
      removed: removedText.length,
      caret: at,
      selLen: Math.max(0, selectionBefore.end - selectionBefore.start),
      docLen: after.length,
    });
    if (storeText && insertedText) fields.insertedText = insertedText;
    if (storeText && removedText) fields.deletedText = removedText;

    log("edit", fields, e.timeStamp);
    onEdit?.(text);
  };

  // ----- clipboard, selection and focus -----
  const onPaste = (e) => {
    const pasted = e.clipboardData?.getData("text/plain") ?? "";
    log(
      "paste",
      withPage({
        ...base,
        pasteSource: pasteSourceOf(pasted),
        added: pasted.length,
      }),
      e.timeStamp,
    );
  };
  const onCopyOrCut = (e) =>
    log(
      e.type,
      { ...base, selLen: Math.max(0, box.selectionEnd - box.selectionStart) },
      e.timeStamp,
    );
  const onSelect = (e) =>
    log(
      "selection",
      {
        ...base,
        caret: box.selectionStart,
        selLen: box.selectionEnd - box.selectionStart,
      },
      e.timeStamp,
    );
  const onFocus = (e) => log("focus", { ...base, focused: true }, e.timeStamp);
  const onBlur = (e) => log("focus", { ...base, focused: false }, e.timeStamp);

  const listeners = {
    keydown: onKeyDown,
    keyup: onKeyUp,
    beforeinput: onBeforeInput,
    input: onInput,
    paste: onPaste,
    copy: onCopyOrCut,
    cut: onCopyOrCut,
    select: onSelect,
    focus: onFocus,
    blur: onBlur,
  };
  for (const [name, fn] of Object.entries(listeners))
    box.addEventListener(name, fn);
  const stopClipboard = startClipboardTracking();

  return {
    getText: () => text,
    setText(value) {
      text = value;
    },
    detach() {
      for (const [name, fn] of Object.entries(listeners))
        box.removeEventListener(name, fn);
      stopClipboard();
    },
  };
}
