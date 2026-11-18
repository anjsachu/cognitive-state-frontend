"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { identifyFace } from "@/lib/backend/identity";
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

// How the face recognition result is shown in the top bar
function identityLabel(identity) {
  if (!identity) return null;
  switch (identity.status) {
    case "checking":
      return { text: "Face ID · checking…", color: "text-[var(--muted)]" };
    case "recognised":
      return {
        text: `Face ID · ${identity.participant} (${identity.similarity?.toFixed(2)})`,
        color: "text-[var(--accent)]",
      };
    case "new":
      return {
        text: `Face ID · new: ${identity.participant}`,
        color: "text-[#9de8dc]",
      };
    case "taken":
      return {
        text: `Face ID · ${identity.participant} already taken`,
        color: "text-[var(--danger)]",
      };
    case "uncertain":
      return {
        text: "Face ID · not sure, calibrating",
        color: "text-[var(--amber)]",
      };
    case "unclear":
      return {
        text: "Face ID · face unclear, calibrating",
        color: "text-[var(--amber)]",
      };
    default:
      return { text: "Face ID · off", color: "text-[var(--faint)]" };
  }
}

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
  // Whether the backend may keep face images and audio of this participant
  const [saveMedia, setSaveMedia] = useState(true);
  // Face recognition before each session: { status, participant, similarity, message, token }
  const [identity, setIdentity] = useState(null);
  const recording = sessionState === "recording";
  // Only the session clock still comes from here
  const { snapshot: mockSnapshot, setSnapshot } =
    useResearchMockData(recording);
  // Real camera and face tracking. The camera is on from calibration until the session stops.
  const tracking = useFaceTracking(sessionState !== "idle");
  const { beginCalibration, endCalibration } = tracking;
  const faceDetected = tracking.metrics?.faceDetected ?? false;
  const faceReady = tracking.status === "running" && faceDetected;
  // The latest browser-side measurements, for the backend's session record
  const metricsRef = useRef(null);
  useEffect(() => {
    metricsRef.current = tracking.metrics;
  }, [tracking.metrics]);

  // Python backend: alertness, engagement, face emotion, voice emotion,
  // intervention rules and the recording of the session.
  const backend = useBackendSession({
    active: recording,
    participantId,
    frameRef: tracking.frameRef,
    videoRef: tracking.videoRef,
    metricsRef,
    recordMedia: saveMedia,
    identityToken: identity?.token ?? null,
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
  else if (!cognitive.calibrated && cognitive.profile_pending) {
    // A returning participant: their saved baseline is used after a 10 s setup check
    scoreNote = "Checking saved profile";
  } else if (!cognitive.calibrated) {
    const left = cognitive.calibration_left_s ?? 0;
    scoreNote = `Calibrating ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  } else if (cognitive.scores && cognitive.scores.drowsiness == null) {
    // The alertness model reads the last 60 s and waits until the face is back in most of it
    scoreNote = "Drowsiness: needs 60 s of face";
  }
  const emotionNote =
    backend.status === "error" ? backend.error : backend.micError;

  const noticeTimer = useRef(0);
  function notify(text, ms = 2400) {
    setEventNotice(text);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setEventNotice(""), ms);
  }

  // Face recognition runs during the 5-second calibration. The face decides who this is:
  // a recognised participant replaces the typed ID and skips the 3-minute calibration.
  useEffect(() => {
    if (sessionState !== "calibrating") return;
    const controller = new AbortController();
    setIdentity({ status: "checking" });
    identifyFace({
      frameRef: tracking.frameRef,
      videoRef: tracking.videoRef,
      participant: participantId,
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        setIdentity(result);
        if (result.status === "recognised") {
          setParticipantId(result.participant);
          notify(result.message, 4000);
        } else if (result.status === "taken") {
          // The typed ID belongs to another person's face: do not start
          setSessionState("idle");
          notify(result.message, 6000);
        }
      })
      .catch(() => {}); // stopped before it finished
    return () => {
      controller.abort();
      setIdentity((current) =>
        current?.status === "checking" ? null : current,
      );
    };
    // The ID is read once, when the calibration starts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionState, tracking.frameRef, tracking.videoRef]);
  const identityDone = Boolean(identity) && identity.status !== "checking";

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
  // The session starts when the 5 seconds are over and the face recognition has answered
  useEffect(() => {
    if (
      sessionState === "calibrating" &&
      faceReady &&
      calibrationCountdown === 0 &&
      identityDone
    ) {
      endCalibration();
      setSessionState("recording");
    }
  }, [
    calibrationCountdown,
    sessionState,
    faceReady,
    endCalibration,
    identityDone,
  ]);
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
    if (recording) {
      const count = backend.events.filter(
        (event) => event.kind === "marker",
      ).length;
      const saved = backend.sendMarker(`Marker ${count + 1}`);
      notify(
        saved
          ? `Event saved at ${clock(snapshot.elapsed)}`
          : "Not saved: backend offline",
      );
      return;
    }
    notify("Start a session before marking events");
  }

  // A self-rating by the participant. These are the labels for retraining the models.
  function rateSleepiness(value) {
    const saved = backend.sendRating("sleepiness_kss", value);
    notify(saved ? `Sleepiness ${value} saved` : "Not saved: backend offline");
  }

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
        // Latest model outputs. The full record of the session is saved on the backend.
        cognitive: backend.cognitive,
        emotions: backend.emotions,
        fused: backend.fused,
        scoreHistory: backend.scoreHistory,
        session: backend.session,
        identity: identity && { ...identity, token: undefined },
        events: backend.events,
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
        {backend.session && (
          <span className="mb-3 ml-5 truncate font-[var(--mono)] text-[8px] uppercase tracking-[.13em] text-[var(--danger)]">
            ● Rec {backend.session.id}
            {backend.session.recordMedia ? "" : " (measurements only)"}
          </span>
        )}
        {identityLabel(identity) && (
          <span
            title={identity.message}
            className={`mb-3 ml-5 truncate font-[var(--mono)] text-[8px] uppercase tracking-[.13em] ${identityLabel(identity).color}`}
          >
            {identityLabel(identity).text}
          </span>
        )}
        <label
          className="mb-2 ml-auto flex h-8 shrink-0 items-center gap-2 border border-[var(--line)] px-3"
          title="Untick for participants who did not agree to their face images and voice being stored. Measurements and predictions are always recorded."
        >
          <input
            type="checkbox"
            checked={saveMedia}
            disabled={sessionState !== "idle"}
            onChange={(event) => setSaveMedia(event.target.checked)}
            className="accent-[var(--accent)]"
          />
          <span className="mono-label">Save images + audio</span>
        </label>
        <label className="mb-2 ml-2 flex h-8 min-w-0 items-center border border-[var(--line)] px-3">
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
        <InterventionsPanel
          items={backend.events}
          active={recording}
          elapsed={snapshot.elapsed}
          onRate={rateSleepiness}
        />
      </div>

      {eventNotice && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 border border-[rgba(182,240,130,.3)] bg-[var(--surface-raised)] px-4 py-2 font-[var(--mono)] text-[8px] text-[var(--accent)] shadow-xl">
          {eventNotice}
        </div>
      )}
    </main>
  );
}
