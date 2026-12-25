"use client";

// components/study/StudyApp.js
// The whole study on one page (/study):
//
//   home ──"Start study"──────► admin token ──► set up the session ──► about you ──► workspace
//        ──"Researcher tools"─► admin token ──► researcher tools
//   "End session" in the workspace asks a few last questions, then goes back home.
//   If the lecture has a knowledge test, the workspace starts with it (the lecture hidden) and
//   the session ends with it again, after the last questions (see KnowledgeTest.js).
//   While the learner reads, Reading.js follows which section of the lecture is on screen,
//   NotesCheck.js compares their notes with the lecture, and Lessons.js offers a micro-lesson
//   when they seem to need one. While the camera or microphone is on, NeuraConnection.js sends
//   them to the NEURA camera and voice models and passes their predictions to ModelStates.js.
//
// The admin token is kept in memory only while the next dialog needs it,
// and forgotten as soon as a session starts or a dialog closes.

import { useCallback, useEffect, useState } from "react";
import { LoggerProvider, useLogger } from "./LoggerProvider.js";
import PageTracker from "./PageTracker.js";
import StudyHeader from "./StudyHeader.js";
import LoggerStatus from "./LoggerStatus.js";
import NotesEditor from "./NotesEditor.js";
import AiChat from "./AiChat.js";
import PdfPane from "./PdfPane.js";
import CheckIns from "./CheckIns.js";
import ModelStates from "./ModelStates.js";
import NeuraConnection from "./NeuraConnection.js";
import { EndQuestions } from "./Questionnaires.js";
import { KnowledgeTest, useKnowledgeTest } from "./KnowledgeTest.js";
import { AttentionProvider } from "./Attention.js";
import { LiveStateProvider } from "./LiveState.js";
import { ReadingProvider } from "./Reading.js";
import { NotesCheckProvider } from "./NotesCheck.js";
import { LessonsProvider } from "./Lessons.js";
import WorkspacePreview from "./WorkspacePreview.js";
import HomeDialog from "./HomeDialog.js";
import TokenDialog from "./TokenDialog.js";
import SetupDialog from "./SetupDialog.js";
import ToolsDialog from "./ToolsDialog.js";
import { cx } from "./ui.js";

// The running session: lecture on the left, notes and AI on the right
function Workspace({ session }) {
  const { log, end } = useLogger();
  const [stage, setStage] = useState("work"); // work | questions (the last questions) | post (the quiz after reading)
  const [lessonOpen, setLessonOpen] = useState(false); // no check-in while a micro-lesson is open
  const [onBreak, setOnBreak] = useState(false); // a break (Lessons.js): the lecture covered, no reading time
  const hasPdf = Boolean(session.materialId && session.materialId !== "none");
  const showAi = session.conditions?.aiBox !== false;
  const showTestTools = session.ui?.testTools !== false;
  const checkInMinutes = session.conditions?.checkInMinutes ?? 0; // older sessions: no check-ins

  // The knowledge test: before reading, and again at the very end
  const test = useKnowledgeTest(hasPdf ? session : null);
  const preTest = hasPdf && test.status === "ready" && !test.done.pre;
  const postTestNext = hasPdf && test.status === "ready" && !test.done.post;
  const notLoadedYet = hasPdf && (test.status === "loading" || preTest); // before reading: the lecture isn't loaded at all
  const lectureHidden = notLoadedYet || (hasPdf && stage === "post"); // after reading: covered, and out of reach

  useEffect(() => {
    if (stage === "questions")
      log("marker", { target: "page", label: "end_questions_shown" });
  }, [stage, log]);

  async function finish(answers) {
    if (answers)
      log("questionnaire", { target: "page", label: "end", ...answers });
    else log("questionnaire", { target: "page", label: "end_skipped" });
    if (postTestNext) setStage("post");
    else await end("completed");
  }

  return (
    <AttentionProvider>
      <LiveStateProvider>
        <ReadingProvider paused={stage !== "work" || lectureHidden || onBreak}>
          <NotesCheckProvider finishing={stage !== "work"}>
            <LessonsProvider
              paused={stage !== "work" || lectureHidden}
              onOpenChange={setLessonOpen}
              onBreakChange={setOnBreak}
            >
              <main className="workspace">
                <PageTracker />
                <ModelStates />
                <NeuraConnection />
                <StudyHeader onEnd={() => setStage("questions")} />
                {showTestTools && <LoggerStatus />}
                <div
                  className={cx("workArea", !hasPdf && "notesOnly")}
                  inert={lectureHidden || onBreak}
                >
                  {hasPdf && !notLoadedYet && (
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
                {checkInMinutes > 0 && (
                  <CheckIns
                    minutes={checkInMinutes}
                    paused={stage !== "work" || lectureHidden || lessonOpen}
                  />
                )}
                {stage === "questions" && (
                  <EndQuestions
                    onFinish={finish}
                    quizNext={postTestNext}
                    onBack={() => {
                      log("marker", {
                        target: "page",
                        label: "end_questions_back",
                      });
                      setStage("work");
                    }}
                  />
                )}
                {hasPdf && test.status === "loading" && (
                  <div
                    className="dialogBackdrop quizBackdrop"
                    aria-hidden="true"
                  />
                )}
                {preTest && (
                  <KnowledgeTest
                    phase="pre"
                    quiz={test.quiz}
                    onDone={test.markDone}
                  />
                )}
                {stage === "post" && (
                  <KnowledgeTest
                    phase="post"
                    quiz={test.quiz}
                    onDone={async (phase) => {
                      test.markDone(phase);
                      await end("completed");
                    }}
                  />
                )}
              </main>
            </LessonsProvider>
          </NotesCheckProvider>
        </ReadingProvider>
      </LiveStateProvider>
    </AttentionProvider>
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
