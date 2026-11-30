"use client";

// components/study/NotesEditor.js
// The notes box. Records how the learner writes:
// - every key press and release (category only, never the actual key)
// - every change to the text: what kind, where, how much was added and removed
//   (and the changed text itself, only if the learner agreed to text storage)
// - pastes, with where the text came from (pdf, ai, notes or outside)
// - copies, cuts, text selections, and focus in and out of the box
// - a snapshot of the whole text every 30 seconds (text only with consent)
// Edits and snapshots also record which PDF page was on screen at that moment.
// The notes are also kept in this browser, so a page reload doesn't lose them.

import { useEffect, useRef } from "react";
import { useLogger } from "./LoggerProvider.js";
import { keyCategory } from "../../lib/client/keyCategory.js";
import { diffText } from "../../lib/client/textDiff.js";
import {
  startClipboardTracking,
  pasteSourceOf,
} from "../../lib/client/clipboardTracker.js";
import { getCurrentPage } from "../../lib/client/position.js";

const SNAPSHOT_EVERY_MS = 30000;
const SAVE_DELAY_MS = 400;
const notesKey = (sessionId) => `studylog:notes:${sessionId}`;

// Adds the PDF page on screen, if there is a PDF
function withPage(fields) {
  const page = getCurrentPage();
  return page ? { ...fields, page } : fields;
}

export default function NotesEditor({
  placeholder = "Take your notes here…",
  height = 320,
}) {
  const { session, log, registerBeforeEnd } = useLogger();
  const boxRef = useRef(null);

  useEffect(() => {
    if (!session) return;

    const box = boxRef.current;
    const storeText = session.consent?.storeText === true;
    const base = { target: "notes" };

    let text = ""; // the text before the next edit
    let lastSnapshotText = null;
    let selectionBefore = { start: 0, end: 0 };
    let saveTimer = null;
    let ended = false; // after "End session" the notes are no longer kept in the browser

    // ----- keep the notes in this browser -----
    const saveNow = () => {
      clearTimeout(saveTimer);
      if (ended) return;
      try {
        localStorage.setItem(notesKey(session.sessionId), text);
      } catch {
        // storage full or blocked: the notes are still on screen
      }
    };
    const saveSoon = () => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(saveNow, SAVE_DELAY_MS);
    };

    try {
      text = localStorage.getItem(notesKey(session.sessionId)) ?? "";
    } catch {
      text = "";
    }
    box.value = text;

    // ----- snapshots -----
    const snapshot = (reason) => {
      if (reason === "timer" && text === lastSnapshotText) return; // nothing changed
      const fields = withPage({ ...base, docLen: text.length, label: reason });
      if (storeText) fields.text = text;
      log("snapshot", fields);
      lastSnapshotText = text;
    };
    snapshot("start"); // the starting point for rebuilding the notes from the edits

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
      saveSoon();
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
    const onFocus = (e) =>
      log("focus", { ...base, focused: true }, e.timeStamp);
    const onBlur = (e) => {
      log("focus", { ...base, focused: false }, e.timeStamp);
      saveNow();
    };

    const stopClipboard = startClipboardTracking();
    const snapshotTimer = setInterval(
      () => snapshot("timer"),
      SNAPSHOT_EVERY_MS,
    );
    const unregisterEnd = registerBeforeEnd(() => {
      snapshot("end");
      ended = true;
      clearTimeout(saveTimer);
      try {
        localStorage.removeItem(notesKey(session.sessionId)); // don't leave notes on a shared computer
      } catch {
        // nothing to remove
      }
    });

    box.addEventListener("keydown", onKeyDown);
    box.addEventListener("keyup", onKeyUp);
    box.addEventListener("beforeinput", onBeforeInput);
    box.addEventListener("input", onInput);
    box.addEventListener("paste", onPaste);
    box.addEventListener("copy", onCopyOrCut);
    box.addEventListener("cut", onCopyOrCut);
    box.addEventListener("select", onSelect);
    box.addEventListener("focus", onFocus);
    box.addEventListener("blur", onBlur);
    window.addEventListener("pagehide", saveNow);

    return () => {
      box.removeEventListener("keydown", onKeyDown);
      box.removeEventListener("keyup", onKeyUp);
      box.removeEventListener("beforeinput", onBeforeInput);
      box.removeEventListener("input", onInput);
      box.removeEventListener("paste", onPaste);
      box.removeEventListener("copy", onCopyOrCut);
      box.removeEventListener("cut", onCopyOrCut);
      box.removeEventListener("select", onSelect);
      box.removeEventListener("focus", onFocus);
      box.removeEventListener("blur", onBlur);
      window.removeEventListener("pagehide", saveNow);
      clearInterval(snapshotTimer);
      unregisterEnd();
      stopClipboard();
      saveNow();
    };
  }, [session, log, registerBeforeEnd]);

  return (
    <textarea
      ref={boxRef}
      data-log-target="notes"
      placeholder={placeholder}
      spellCheck
      style={{
        width: "100%",
        height,
        minHeight: 200,
        padding: 12,
        fontSize: 15,
        lineHeight: 1.6,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
        border: "1px solid #ccc",
        borderRadius: 8,
        resize: "vertical",
        boxSizing: "border-box",
      }}
    />
  );
}
