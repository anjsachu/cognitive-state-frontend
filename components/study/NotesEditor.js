"use client";

// components/study/NotesEditor.js
// The notes box. Typing is recorded by lib/client/typingLogger.js
// (keys as categories only, edits, pastes with their source, copies, selections, focus).
// On top of that, this box:
// - takes a snapshot of the whole text at the start, every 30 seconds and at the end
//   (the text itself only with text consent)
// - keeps the notes in this browser, so a page reload doesn't lose them
// - lets the notes check read them (lib/client/notes.js, components/study/NotesCheck.js)

import { useEffect, useRef } from "react";
import { useLogger } from "./LoggerProvider.js";
import { attachTypingLogger } from "../../lib/client/typingLogger.js";
import { withPage } from "../../lib/client/position.js";
import { setNotesReader } from "../../lib/client/notes.js";
import { Icon } from "./ui.js";

const SNAPSHOT_EVERY_MS = 30000;
const SAVE_DELAY_MS = 400;
const notesKey = (sessionId) => `studylog:notes:${sessionId}`;

export default function NotesEditor({ placeholder = "Take your notes here…" }) {
  const { session, log, registerBeforeEnd } = useLogger();
  const boxRef = useRef(null);

  useEffect(() => {
    if (!session) return;

    const box = boxRef.current;
    const storeText = session.consent?.storeText === true;
    let typing = null;
    let lastSnapshotText = null;
    let saveTimer = null;
    let ended = false; // after "End session" the notes are no longer kept in the browser

    // ----- keep the notes in this browser -----
    const saveNow = () => {
      clearTimeout(saveTimer);
      if (ended || !typing) return;
      try {
        localStorage.setItem(notesKey(session.sessionId), typing.getText());
      } catch {
        // storage full or blocked: the notes are still on screen
      }
    };
    const saveSoon = () => {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(saveNow, SAVE_DELAY_MS);
    };

    try {
      box.value = localStorage.getItem(notesKey(session.sessionId)) ?? "";
    } catch {
      box.value = "";
    }

    typing = attachTypingLogger(box, {
      target: "notes",
      log,
      storeText,
      onEdit: saveSoon,
    });
    setNotesReader(() => typing.getText());

    // ----- snapshots -----
    const snapshot = (reason) => {
      const text = typing.getText();
      if (reason === "timer" && text === lastSnapshotText) return; // nothing changed
      const fields = withPage({
        target: "notes",
        docLen: text.length,
        label: reason,
      });
      if (storeText) fields.text = text;
      log("snapshot", fields);
      lastSnapshotText = text;
    };
    snapshot("start"); // the starting point for rebuilding the notes from the edits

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

    box.addEventListener("blur", saveNow);
    window.addEventListener("pagehide", saveNow);

    return () => {
      box.removeEventListener("blur", saveNow);
      window.removeEventListener("pagehide", saveNow);
      clearInterval(snapshotTimer);
      unregisterEnd();
      saveNow();
      setNotesReader(null);
      typing.detach();
    };
  }, [session, log, registerBeforeEnd]);

  return (
    <section className="notesPanel">
      <div className="panelTitle">
        <div>
          <Icon name="note" />
          <h2>Your notes</h2>
        </div>
      </div>
      <textarea
        ref={boxRef}
        data-log-target="notes"
        aria-label="Notes"
        placeholder={placeholder}
        spellCheck
      />
    </section>
  );
}
