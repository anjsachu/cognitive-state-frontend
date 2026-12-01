"use client";

// components/study/StudyHeader.js
// The bar at the top of a running session: the participant code, whether the work
// is being saved, "I'm stuck" (if switched on in the settings), the camera and
// microphone switches, and "End session".

import { useState } from "react";
import { useLogger, useLoggerStatus } from "./LoggerProvider.js";
import MediaControls from "./MediaControls.js";
import { StuckButton } from "./CheckIns.js";
import { cx } from "./ui.js";

function SaveState() {
  const status = useLoggerStatus();

  let kind = null;
  let text = "Saving automatically";
  if (status?.fatal) {
    kind = "failed";
    text = "Not saving. Please tell the researcher.";
  } else if (status?.lastError && status.waiting > 0) {
    kind = "waiting";
    text =
      "No connection. Your work is kept in this browser and sent when it's back.";
  }

  return (
    <div className={cx("saveState", kind)} role="status">
      <span className="saveDot" />
      {text}
    </div>
  );
}

export default function StudyHeader() {
  const { session, end } = useLogger();
  const [confirming, setConfirming] = useState(false);
  const [ending, setEnding] = useState(false);

  async function onEnd() {
    setEnding(true);
    await end("completed");
  }

  return (
    <header className="sessionBar">
      <h1 className="sessionIdentity">
        <span className="eyebrow">Note-taking study</span>
        <b>{session.participantCode}</b>
      </h1>
      <SaveState />
      <div className="sessionActions">
        {session.conditions?.stuckButton && <StuckButton />}
        <MediaControls />
        <button
          type="button"
          className="button secondary"
          onClick={() => setConfirming(true)}
          disabled={confirming}
        >
          End session
        </button>
      </div>
      {confirming && (
        <div
          className="endConfirm"
          role="alertdialog"
          aria-label="End the session?"
        >
          <span>End the session? You can&apos;t continue it afterwards.</span>
          <button
            type="button"
            className="button danger small"
            onClick={onEnd}
            disabled={ending}
          >
            {ending ? "Ending…" : "Yes, end session"}
          </button>
          <button
            type="button"
            className="button ghost small"
            onClick={() => setConfirming(false)}
            disabled={ending}
          >
            Keep working
          </button>
        </div>
      )}
    </header>
  );
}
