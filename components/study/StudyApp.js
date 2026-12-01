"use client";

// components/study/StudyApp.js
// The whole study on one page (/study):
//
//   home ──"Start study"──────► admin token ──► set up the session ──► workspace
//        ──"Researcher tools"─► admin token ──► researcher tools
//   "End session" in the workspace goes back home.
//
// The admin token is kept in memory only while the next dialog needs it,
// and forgotten as soon as a session starts or a dialog closes.

import { useCallback, useState } from "react";
import { LoggerProvider, useLogger } from "./LoggerProvider.js";
import PageTracker from "./PageTracker.js";
import StudyHeader from "./StudyHeader.js";
import LoggerStatus from "./LoggerStatus.js";
import NotesEditor from "./NotesEditor.js";
import AiChat from "./AiChat.js";
import PdfPane from "./PdfPane.js";
import CheckIns from "./CheckIns.js";
import WorkspacePreview from "./WorkspacePreview.js";
import HomeDialog from "./HomeDialog.js";
import TokenDialog from "./TokenDialog.js";
import SetupDialog from "./SetupDialog.js";
import ToolsDialog from "./ToolsDialog.js";
import { cx } from "./ui.js";

// The running session: lecture on the left, notes and AI on the right
function Workspace({ session }) {
  const hasPdf = Boolean(session.materialId && session.materialId !== "none");
  const showAi = session.conditions?.aiBox !== false;
  const showTestTools = session.ui?.testTools !== false;
  const checkInMinutes = session.conditions?.checkInMinutes ?? 0; // older sessions: no check-ins

  return (
    <main className="workspace">
      <PageTracker />
      <StudyHeader />
      {showTestTools && <LoggerStatus />}
      <div className={cx("workArea", !hasPdf && "notesOnly")}>
        {hasPdf && (
          <PdfPane
            materialId={session.materialId}
            title={session.materialTitle}
          />
        )}
        <aside className={cx("writingColumn", !showAi && "noAi")}>
          <NotesEditor />
          {showAi && <AiChat />}
        </aside>
      </div>
      {checkInMinutes > 0 && <CheckIns minutes={checkInMinutes} />}
    </main>
  );
}

function StudyScreen() {
  const { ready, session, lastEnd } = useLogger();
  const [step, setStep] = useState("home"); // home | token-start | setup | token-tools | tools
  const [token, setToken] = useState(null);

  const goHome = useCallback(() => {
    setToken(null);
    setStep("home");
  }, []);

  if (!ready) return <p className="loading">Loading…</p>;
  if (session) return <Workspace session={session} />;

  return (
    <>
      <WorkspacePreview />
      {step === "home" && (
        <HomeDialog
          lastEnd={lastEnd}
          onStart={() => setStep("token-start")}
          onTools={() => setStep("token-tools")}
        />
      )}
      {step === "token-start" && (
        <TokenDialog
          purpose="start"
          onBack={goHome}
          onUnlocked={(value) => {
            setToken(value);
            setStep("setup");
          }}
        />
      )}
      {step === "setup" && (
        <SetupDialog adminToken={token} onStarted={goHome} onBack={goHome} />
      )}
      {step === "token-tools" && (
        <TokenDialog
          purpose="tools"
          onBack={goHome}
          onUnlocked={(value) => {
            setToken(value);
            setStep("tools");
          }}
        />
      )}
      {step === "tools" && <ToolsDialog adminToken={token} onClose={goHome} />}
    </>
  );
}

export default function StudyApp() {
  return (
    <LoggerProvider>
      <StudyScreen />
    </LoggerProvider>
  );
}
