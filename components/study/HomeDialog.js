"use client";

// components/study/HomeDialog.js
// The first thing on the page: start a study session, or open the researcher tools.
// Both ask for the admin token next.

import { Icon } from "./ui.js";

function EndMessage({ result }) {
  if (!result) return null;
  if (result.allSent) {
    return (
      <div className="successMessage" role="status">
        <Icon name="check" />
        <span>
          <b>Session ended.</b> All events were saved on the server. Thank you!
        </span>
      </div>
    );
  }
  return (
    <div className="warningMessage" role="status">
      <Icon name="warning" />
      <span>
        <b>Session ended.</b> {result.left} event(s) could not be sent yet. They
        are kept in this browser and will be sent the next time this page opens.
      </span>
    </div>
  );
}

export default function HomeDialog({ lastEnd, onStart, onTools }) {
  return (
    <div className="dialogBackdrop mandatoryBackdrop">
      <div
        className="entryDialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="entry-title"
      >
        <div className="entryMark">
          <Icon name="note" size={23} />
        </div>
        <span className="modalStep">Research project</span>
        <h1 id="entry-title">Note-taking study</h1>
        <p>Choose where you would like to begin.</p>
        <EndMessage result={lastEnd} />
        <div className="entryActions">
          <button type="button" className="entryCard" onClick={onTools}>
            <span className="entryCardIcon">
              <Icon name="settings" />
            </span>
            <span className="entryCardText">
              <b>Researcher tools</b>
              <small>Manage lectures, session data and study settings.</small>
            </span>
            <Icon name="arrow" />
          </button>
          <button
            type="button"
            className="entryCard startEntry"
            onClick={onStart}
          >
            <span className="entryCardIcon">
              <Icon name="book" />
            </span>
            <span className="entryCardText">
              <b>Start study</b>
              <small>
                Set up a participant and begin the note-taking session.
              </small>
            </span>
            <Icon name="arrow" />
          </button>
        </div>
        <p className="entryFootnote">
          Both options ask for the admin token first.
        </p>
      </div>
    </div>
  );
}
