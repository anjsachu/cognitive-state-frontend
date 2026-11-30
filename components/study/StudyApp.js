"use client";

// components/study/StudyApp.js
// The study page: the start form first, then the study screen
// (the lecture PDF on the left, the notes on the right).

import { LoggerProvider, useLogger } from "./LoggerProvider.js";
import SessionStartForm from "./SessionStartForm.js";
import PageTracker from "./PageTracker.js";
import LoggerStatus from "./LoggerStatus.js";
import NotesEditor from "./NotesEditor.js";
import PdfPane from "./PdfPane.js";

const WORK_AREA_HEIGHT = "calc(100vh - 260px)";

function EndMessage({ result }) {
  if (!result) return null;
  return (
    <p
      style={{
        background: "#f3f3f3",
        padding: 12,
        borderRadius: 8,
        maxWidth: 520,
      }}
    >
      {result.allSent
        ? "Session ended. All events were saved on the server."
        : `Session ended. ${result.left} event(s) could not be sent yet. They are kept in this browser and will be sent the next time this page opens.`}
    </p>
  );
}

function StudyScreen() {
  const { ready, session, lastEnd } = useLogger();

  if (!ready) return <p>Loading…</p>;

  if (!session) {
    return (
      <div style={{ display: "grid", gap: 16 }}>
        <EndMessage result={lastEnd} />
        <SessionStartForm />
      </div>
    );
  }

  const hasPdf = session.materialId && session.materialId !== "none";

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <PageTracker />
      <LoggerStatus />
      <div
        style={{
          display: "grid",
          gridTemplateColumns: hasPdf
            ? "minmax(0, 3fr) minmax(0, 2fr)"
            : "minmax(0, 1fr)",
          gap: 16,
          height: WORK_AREA_HEIGHT,
          minHeight: 480,
        }}
      >
        {hasPdf && <PdfPane materialId={session.materialId} />}
        <NotesEditor height="100%" />
      </div>
    </div>
  );
}

export default function StudyApp() {
  return (
    <LoggerProvider>
      <StudyScreen />
    </LoggerProvider>
  );
}
