"use client";

// components/study/LoggerStatus.js
// The testing strip under the top bar: what the logger is doing right now.
// Shown only while "Show the testing strip" is on (Researcher tools → Settings).

import { useLogger, useLoggerStatus } from "./LoggerProvider.js";
import { SHOW_CHECK_IN_NOW } from "./CheckIns.js";
import { useAttention, describeAttention } from "./Attention.js";
import { sendTestPredictions } from "./ModelStates.js";
import { useLiveState, describeLiveState } from "./LiveState.js";
import { useReading, describeReading } from "./Reading.js";
import { useNotesCheck, describeNotes } from "./NotesCheck.js";
import {
  useLessons,
  describeLessons,
  SHOW_LESSON_NOW,
  SHOW_BREAK_NOW,
} from "./Lessons.js";
import { useNeuraStatus, describeNeura } from "./NeuraConnection.js";
import { nowEpochMs } from "../../lib/client/clock.js";

export default function LoggerStatus() {
  const { session, log } = useLogger();
  const status = useLoggerStatus(); // changes every second, so the times below stay current
  const attention = useAttention();
  const live = useLiveState();
  const reading = useReading();
  const notes = useNotesCheck();
  const lessons = useLessons();
  const neura = useNeuraStatus();

  if (!session) return null;

  return (
    <div className="testingStrip">
      <span className="testLabel">Testing</span>
      <span>
        Session <code>{session.sessionId}</code>
      </span>
      <span>
        <b>{status?.logged ?? 0}</b> events recorded
      </span>
      <span>
        <b>{status?.sent ?? 0}</b> saved on the server
      </span>
      <span>
        <b>{status?.waiting ?? 0}</b> waiting
      </span>
      {status?.rejected > 0 && (
        <span className="testProblem">{status.rejected} rejected</span>
      )}
      {status?.lastError && (
        <span className="testProblem">
          {status.lastError}
          {status.retryInMs > 0
            ? ` (next try in ${Math.ceil(status.retryInMs / 1000)} s)`
            : ""}
        </span>
      )}
      {status?.fatal && <span className="testProblem">{status.fatal}</span>}
      <span data-testid="attention">
        Attention: <b>{describeAttention(attention)}</b>
      </span>
      <span data-testid="live-state">
        State: <b>{describeLiveState(live)}</b>
      </span>
      {session.materialId && session.materialId !== "none" && (
        <span data-testid="reading">
          Section: <b>{describeReading(reading)}</b>
        </span>
      )}
      {session.materialId && session.materialId !== "none" && (
        <span data-testid="notes-check">
          Notes: <b>{describeNotes(notes)}</b>
        </span>
      )}
      {session.materialId && session.materialId !== "none" && (
        <span data-testid="lessons">
          Lessons:{" "}
          <b>{describeLessons(lessons, nowEpochMs() - session.startEpochMs)}</b>
        </span>
      )}
      {(session.consent?.camera || session.consent?.mic) && (
        <span data-testid="neura">
          Camera models: <b>{describeNeura(neura)}</b>
        </span>
      )}
      <button
        type="button"
        onClick={() => log("marker", { target: "page", label: "test_button" })}
      >
        Send a test event
      </button>
      {session.conditions?.checkInMinutes > 0 && (
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event(SHOW_CHECK_IN_NOW))}
        >
          Show a check-in
        </button>
      )}
      {lessons.on && (
        <button
          type="button"
          title="A micro-lesson about the section on screen, always shown (recorded as a test)"
          onClick={() => window.dispatchEvent(new Event(SHOW_LESSON_NOW))}
        >
          Show a lesson
        </button>
      )}
      {lessons.breaksOn && (
        <button
          type="button"
          title="The break card, always shown (recorded as a test)"
          onClick={() => window.dispatchEvent(new Event(SHOW_BREAK_NOW))}
        >
          Show a break
        </button>
      )}
      {(session.consent?.camera || session.consent?.mic) && (
        <button
          type="button"
          title="Made-up camera and voice predictions, to check they are recorded"
          onClick={sendTestPredictions}
        >
          Send test predictions
        </button>
      )}
    </div>
  );
}
