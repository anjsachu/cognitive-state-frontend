"use client";

import { useEffect, useMemo, useState } from "react";
import {
  mergeBackendData,
  useBackendSession,
} from "@/lib/backend/useBackendSession";
import {
  mergeFaceData,
  useFaceTracking,
} from "@/lib/face-tracking/useFaceTracking";
import { initialSnapshot, useResearchMockData } from "@/lib/mock-data";
import CameraPanel from "./CameraPanel";
import DashboardHeader from "./DashboardHeader";
import EmotionPanel from "./EmotionPanel";
import EyeMetricsPanel from "./EyeMetricsPanel";
import HeadMouthPanel from "./HeadMouthPanel";
import InputLayersPanel from "./InputLayersPanel";
import InterventionsPanel from "./InterventionsPanel";
import OverlayLayersPanel from "./OverlayLayersPanel";
import StateScoresPanel from "./StateScoresPanel";

export default function DashboardShell() {
  const [sessionState, setSessionState] = useState("idle");
  const [calibrationCountdown, setCalibrationCountdown] = useState(5);
  const [participantId, setParticipantId] = useState("P-0241");
  const [studyName, setStudyName] = useState("Adaptive Learning Study");
  const [overlays, setOverlays] = useState([
    true,
    true,
    true,
    false,
    true,
    false,
    true,
  ]);
  const [eventNotice, setEventNotice] = useState("");
  const recording = sessionState === "recording";
  // Only the session clock still comes from here
  const { snapshot: mockSnapshot, setSnapshot } =
    useResearchMockData(recording);

  // Real camera and face tracking. The camera is on from calibration until the session stops.
  const tracking = useFaceTracking(sessionState !== "idle");
  const { beginCalibration, endCalibration } = tracking;
  const faceDetected = tracking.metrics?.faceDetected ?? false;
  const faceReady = tracking.status === "running" && faceDetected;

  // Python backend: alertness, engagement, face emotion and voice emotion.
  const backend = useBackendSession({
    active: recording,
    participantId,
    frameRef: tracking.frameRef,
    videoRef: tracking.videoRef,
  });

  // Live values replace the placeholder values with the same names.
  const snapshot = useMemo(
    () =>
      mergeBackendData(
        mergeFaceData(
          mockSnapshot,
          recording ? tracking.metrics : null,
          tracking.history,
        ),
        backend,
        recording,
      ),
    [mockSnapshot, recording, tracking.metrics, tracking.history, backend],
  );

  // Why the state scores are not showing yet, if they are not
  const cognitive = backend.cognitive;
  let scoreNote = "";
  if (backend.status === "error") scoreNote = "Backend offline";
  else if (backend.status !== "live") scoreNote = "Connecting";
  else if (backend.models && !backend.models.cognitive)
    scoreNote = "Model not loaded";
  else if (!cognitive) scoreNote = "Collecting data";
  else if (cognitive.status === "no_face") scoreNote = "Face not visible";
  else if (!cognitive.calibrated) {
    const left = cognitive.calibration_left_s ?? 0;
    scoreNote = `Calibrating ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  }
  const emotionNote =
    backend.status === "error" ? backend.error : backend.micError;

  // The 5-second calibration only counts while a face is in view.
  // If the face is lost, it starts again.
  useEffect(() => {
    if (sessionState !== "calibrating" || !faceReady) return;
    setCalibrationCountdown(5);
    beginCalibration();
    const timer = window.setInterval(() => {
      setCalibrationCountdown((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sessionState, faceReady, beginCalibration]);

  useEffect(() => {
    if (
      sessionState === "calibrating" &&
      faceReady &&
      calibrationCountdown === 0
    ) {
      endCalibration();
      setSessionState("recording");
    }
  }, [calibrationCountdown, sessionState, faceReady, endCalibration]);

  function startCalibration() {
    setSnapshot(initialSnapshot);
    setCalibrationCountdown(5);
    setSessionState("calibrating");
  }

  function toggleSession() {
    if (sessionState === "idle") {
      startCalibration();
    } else setSessionState("idle");
  }

  const clock = (seconds) =>
    `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(Math.floor(seconds) % 60).padStart(2, "0")}`;

  // Mark event: saved at once in the session log on the backend. There is no
  // text box on purpose, because a pop-up would pause the camera tracking.
  function markEvent() {
    if (!recording) {
      setEventNotice("Start a session before marking events");
    } else {
      const saved = backend.sendMarker(`Marker ${backend.markers.length + 1}`);
      setEventNotice(
        saved
          ? `Event saved at ${clock(snapshot.elapsed)}`
          : "Not saved: backend offline",
      );
    }
    window.setTimeout(() => setEventNotice(""), 2400);
  }

  const events = backend.markers.map((marker) => ({
    time: clock(marker.t),
    kind: "marker",
    text: marker.note,
  }));

  // Which inputs are really working right now
  const inputStatus = {
    face: tracking.status === "running" && faceDetected ? "live" : "off",
    voice: backend.micReady ? "live" : "off",
    server: backend.status === "live" ? "live" : "off",
  };

  function exportData() {
    const payload = JSON.stringify(
      {
        participantId,
        studyName,
        exportedAt: new Date().toISOString(),
        snapshot,
        // Latest model outputs. The full record of the session is in backend/logs.
        cognitive: backend.cognitive,
        emotions: backend.emotions,
        fused: backend.fused,
        scoreHistory: backend.scoreHistory,
        markers: backend.markers,
        // Every blink, yawn and nod detected since calibration (times in ms since page load).
        faceEvents: tracking.getEvents(),
      },
      null,
      2,
    );
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(
      new Blob([payload], { type: "application/json" }),
    );
    anchor.download = `${participantId || "participant"}-neura-session.json`;
    anchor.click();
    URL.revokeObjectURL(anchor.href);
  }

  return (
    <main className="min-h-screen w-full max-w-full overflow-x-hidden bg-[var(--bg)]">
      <DashboardHeader
        sessionState={sessionState}
        elapsed={snapshot.elapsed}
        participantId={participantId}
        onParticipantChange={setParticipantId}
        onToggleSession={toggleSession}
        onMarkEvent={markEvent}
        onExport={exportData}
      />
      <nav className="flex h-[45px] items-end border-b border-[var(--line)] px-5">
        <span className="mb-3 font-[var(--mono)] text-[8px] uppercase tracking-[.13em] text-[var(--accent)]">
          Live
        </span>
        <label className="mb-2 ml-auto flex h-8 min-w-0 items-center border border-[var(--line)] px-3">
          <span className="mono-label mr-2 shrink-0">Study</span>
          <input
            aria-label="Study name"
            value={studyName}
            onChange={(event) => setStudyName(event.target.value)}
            className="w-44 min-w-0 bg-transparent font-[var(--mono)] text-[8px] text-[var(--ink)] outline-none"
          />
        </label>
      </nav>

      <div className="grid min-h-[590px] w-full grid-cols-[190px_minmax(0,1fr)_225px]">
        <InputLayersPanel
          data={snapshot}
          active={recording}
          status={inputStatus}
          audioLevel={backend.loudness}
        />
        <CameraPanel
          data={snapshot}
          sessionState={sessionState}
          countdown={calibrationCountdown}
          onCalibrate={startCalibration}
          videoRef={tracking.videoRef}
          frameRef={tracking.frameRef}
          connectionsRef={tracking.connectionsRef}
          overlays={overlays}
          trackingStatus={tracking.status}
          trackingError={tracking.error}
          faceDetected={faceDetected}
          onRetry={tracking.retry}
          levels={backend.levels}
          micReady={backend.micReady}
        />
        <aside className="min-w-0 border-l border-[var(--line)] p-3">
          <OverlayLayersPanel
            active={overlays}
            onToggle={(index) =>
              setOverlays((items) =>
                items.map((item, itemIndex) =>
                  itemIndex === index ? !item : item,
                ),
              )
            }
          />
          <StateScoresPanel
            data={snapshot}
            active={recording}
            note={scoreNote}
          />
        </aside>
      </div>
      <div className="grid w-full grid-cols-4 gap-2 border-t border-[var(--line)] p-3">
        <EyeMetricsPanel data={snapshot} active={recording} />
        <HeadMouthPanel data={snapshot} active={recording} />
        <EmotionPanel
          emotions={backend.emotions}
          voiceWeight={backend.fused?.weights?.voice ?? 0}
          agree={backend.fused?.agree}
          note={emotionNote}
          active={recording}
        />
        <InterventionsPanel items={events} active={recording} />
      </div>

      {eventNotice && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 border border-[rgba(182,240,130,.3)] bg-[var(--surface-raised)] px-4 py-2 font-[var(--mono)] text-[8px] text-[var(--accent)] shadow-xl">
          {eventNotice}
        </div>
      )}
    </main>
  );
}
