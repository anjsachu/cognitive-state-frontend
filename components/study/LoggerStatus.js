"use client";

// components/study/LoggerStatus.js
// A small panel that shows what the logger is doing. Useful while testing;
// hide it from participants later.

import { useState } from "react";
import { useLogger, useLoggerStatus } from "./LoggerProvider.js";

const row = {
  display: "flex",
  justifyContent: "space-between",
  padding: "2px 0",
};

export default function LoggerStatus() {
  const { session, log, end } = useLogger();
  const status = useLoggerStatus();
  const [ending, setEnding] = useState(false);

  if (!session) return null;

  async function onEnd() {
    setEnding(true);
    await end("completed");
  }

  return (
    <section
      style={{
        border: "1px solid #ccc",
        borderRadius: 8,
        padding: 12,
        maxWidth: 520,
        fontSize: 14,
      }}
    >
      <div style={row}>
        <span>Participant</span>
        <strong>{session.participantCode}</strong>
      </div>
      <div style={row}>
        <span>Session</span>
        <code>{session.sessionId}</code>
      </div>
      <div style={row}>
        <span>Events recorded</span>
        <span>{status?.logged ?? 0}</span>
      </div>
      <div style={row}>
        <span>Saved on the server</span>
        <span>{status?.sent ?? 0}</span>
      </div>
      <div style={row}>
        <span>Waiting to be sent</span>
        <span>{status?.waiting ?? 0}</span>
      </div>
      {status?.rejected > 0 && (
        <div style={row}>
          <span>Rejected by the server</span>
          <span>{status.rejected}</span>
        </div>
      )}
      {status?.lastError && (
        <p style={{ color: "#8a5a00", margin: "6px 0" }}>
          {status.lastError}
          {status.retryInMs > 0
            ? ` (next try in ${Math.ceil(status.retryInMs / 1000)} s)`
            : ""}
        </p>
      )}
      {status?.fatal && (
        <p style={{ color: "#b00020", margin: "6px 0" }}>{status.fatal}</p>
      )}

      <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
        <button
          type="button"
          onClick={() =>
            log("marker", { target: "page", label: "test_button" })
          }
        >
          Send a test event
        </button>
        <button type="button" onClick={onEnd} disabled={ending}>
          {ending ? "Ending…" : "End session"}
        </button>
      </div>
    </section>
  );
}
