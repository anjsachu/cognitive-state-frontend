"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
import { LIMITS, MIN_PX, Splitter, usePanelSizes } from "./Splitter.js";
import HomeDialog from "./HomeDialog.js";
import TokenDialog from "./TokenDialog.js";
import SetupDialog from "./SetupDialog.js";
import ToolsDialog from "./ToolsDialog.js";
import { cx } from "./ui.js";

function Workspace({ session }) {
  const { log, end } = useLogger();
  const [stage, setStage] = useState("work");
  const [lessonOpen, setLessonOpen] = useState(false);
  const [onBreak, setOnBreak] = useState(false);
  const hasPdf = Boolean(session.materialId && session.materialId !== "none");
  const showAi = session.conditions?.aiBox !== false;
  const showTestTools = session.ui?.testTools !== false;
  const checkInMinutes = session.conditions?.checkInMinutes ?? 0;

  const workRef = useRef(null);
  const columnRef = useRef(null);
  const panels = usePanelSizes(session.sessionId, log);
  const size = (ref, side) => ref.current?.getBoundingClientRect()[side] || 0;
  const lectureMin = () => {
    const w = size(workRef, "width");
    return Math.max(1 - LIMITS.writing[1], w ? MIN_PX.lecture / w : 0);
  };
  const lectureMax = () => {
    const w = size(workRef, "width");
    return Math.min(1 - LIMITS.writing[0], w ? 1 - MIN_PX.writing / w : 1);
  };
  const notesMin = () => {
    const h = size(columnRef, "height");
    return Math.max(LIMITS.notes[0], h ? MIN_PX.notes / h : 0);
  };
  const notesMax = () => {
    const h = size(columnRef, "height");
    return Math.min(LIMITS.notes[1], h ? 1 - MIN_PX.ai / h : 1);
  };

  const test = useKnowledgeTest(hasPdf ? session : null);
  const preTest = hasPdf && test.status === "ready" && !test.done.pre;
  const postTestNext = hasPdf && test.status === "ready" && !test.done.post;
  const notLoadedYet = hasPdf && (test.status === "loading" || preTest);
  const lectureHidden = notLoadedYet || (hasPdf && stage === "post");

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
                  ref={workRef}
                  className={cx("workArea", !hasPdf && "notesOnly")}
                  style={
                    hasPdf && !notLoadedYet
                      ? { "--work-columns": panels.columns }
                      : undefined
                  }
                  inert={lectureHidden || onBreak}
                >
                  {hasPdf && !notLoadedYet && (
                    <PdfPane
                      materialId={session.materialId}
                      title={session.materialTitle}
                    />
                  )}
                  {hasPdf && !notLoadedYet && (
                    <Splitter
                      orientation="vertical"
                      container={workRef}
                      position={1 - panels.sizes.writing}
                      min={lectureMin}
                      max={lectureMax}
                      onMove={(p) => panels.move({ writing: 1 - p })}
                      onDone={panels.done}
                      onReset={() => panels.reset("writing")}
                      label="Width of the lecture"
                    />
                  )}
                  <aside
                    ref={columnRef}
                    className={cx("writingColumn", !showAi && "noAi")}
                    style={
                      showAi ? { "--writing-rows": panels.rows } : undefined
                    }
                  >
                    <NotesEditor />
                    {showAi && (
                      <Splitter
                        orientation="horizontal"
                        container={columnRef}
                        position={panels.sizes.notes}
                        min={notesMin}
                        max={notesMax}
                        onMove={(p) => panels.move({ notes: p })}
                        onDone={panels.done}
                        onReset={() => panels.reset("notes")}
                        label="Height of the notes"
                      />
                    )}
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
  const [step, setStep] = useState("home");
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
