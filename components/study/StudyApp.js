"use client";

// components/study/StudyApp.js
// The study page: the start form first, then the study screen:
//   top:    logger status, camera and microphone switches
//   left:   the lecture PDF
//   right:  the notes, with the AI question box under them

import { LoggerProvider, useLogger } from "./LoggerProvider.js";
import SessionStartForm from "./SessionStartForm.js";
import PageTracker from "./PageTracker.js";
import LoggerStatus from "./LoggerStatus.js";
import MediaControls from "./MediaControls.js";
import NotesEditor from "./NotesEditor.js";
import AiChat from "./AiChat.js";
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
      <div
        style={{
          display: "flex",
          gap: 16,
          flexWrap: "wrap",
          alignItems: "flex-start",
        }}
      >
        <div style={{ flex: "0 1 520px" }}>
          <LoggerStatus />
        </div>
        <MediaControls />
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: hasPdf
            ? "minmax(0, 3fr) minmax(0, 2fr)"
            : "minmax(0, 1fr)",
          gap: 16,
          height: WORK_AREA_HEIGHT,
          minHeight: 520,
        }}
      >
        {hasPdf && <PdfPane materialId={session.materialId} />}
        <div
          style={{
            display: "grid",
            gridTemplateRows: "minmax(0, 3fr) minmax(0, 2fr)",
            gap: 16,
            minHeight: 0,
          }}
        >
          <NotesEditor height="100%" />
          <AiChat height="100%" />
        </div>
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
