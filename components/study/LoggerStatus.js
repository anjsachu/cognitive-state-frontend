"use client";

// components/study/LoggerStatus.js
// The testing strip under the top bar: what the logger is doing right now.
// Shown only while "Show the testing strip" is on (Researcher tools → Settings).

import { useLogger, useLoggerStatus } from "./LoggerProvider.js";
import { SHOW_CHECK_IN_NOW } from "./CheckIns.js";

export default function LoggerStatus() {
  const { session, log } = useLogger();
  const status = useLoggerStatus();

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
    </div>
  );
}
