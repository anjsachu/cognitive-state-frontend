"use client";

// components/study/NeuraConnection.js
// Connects the study page to the NEURA backend (the camera and voice models) while the camera or
// microphone is on. It uses the streams MediaControls.js already has (no second camera request):
//   camera on      face tracking in the browser (lib/neura/faceTracker.js) -> face measurements and
//                  face pictures to the backend -> alertness, engagement, boredom, confusion,
//                  frustration and face emotion
//   microphone on  spoken sentences (lib/neura/microphone.js) -> voice emotion
//   both on        also the backend's combined emotion
// Every prediction goes to ModelStates.js, which records it (model_state) and feeds the live state.
// Only predictions are recorded, never pictures or sound, and the backend is asked to record
// nothing (see lib/neura/link.js). If the participant also ticked "Also store the face
// measurements" (consent.cameraFeatures), lib/neura/featureRecorder.js stores the face measurements
// the camera models use, 10 a second while face tracking runs (the camera-feature dataset).
//
// Where the backend is: NEXT_PUBLIC_BACKEND_WS in .env.local (the same setting as the dashboard),
// e.g. ws://localhost:8000/ws/session on the study computer (the default) or
// wss://<your-space>.hf.space/ws/session. NEXT_PUBLIC_BACKEND_KEY must match the backend's
// ACCESS_KEY, if it has one. The backend's ALLOWED_ORIGINS must include this app's address.
//
// Recorded as markers: neura_connected, neura_calibrated (the camera models are calibrated, about
// 3 minutes after the start), neura_lost, neura_unreachable, neura_refused, face_tracking_failed,
// microphone_failed, camera_features_refused, camera_features_dropped. The testing strip shows the
// status (useNeuraStatus).

import { useEffect, useSyncExternalStore } from "react";
import { useLogger } from "./LoggerProvider.js";
import { MEDIA_EVENT } from "./MediaControls.js";
import { sendPrediction } from "./ModelStates.js";
import { NeuraLink } from "../../lib/neura/link.js";
import { FaceTracker } from "../../lib/neura/faceTracker.js";
import { SentenceCutter } from "../../lib/neura/microphone.js";
import { FeatureRecorder } from "../../lib/neura/featureRecorder.js";
import { nowEpochMs } from "../../lib/client/clock.js";

const BACKEND_WS =
  process.env.NEXT_PUBLIC_BACKEND_WS || "ws://localhost:8000/ws/session";
const BACKEND_KEY = process.env.NEXT_PUBLIC_BACKEND_KEY || "";
export const BACKEND_URL = BACKEND_KEY
  ? `${BACKEND_WS}?key=${encodeURIComponent(BACKEND_KEY)}`
  : BACKEND_WS;

// ----- the status, for the testing strip -----
const OFF = {
  status: "off",
  error: "",
  models: null,
  calibrating: false,
  calibrationLeftS: null,
  face: "off",
  mic: "off",
  cameraData: null, // the camera-feature dataset: { recording, saved, waiting, dropped, refused }
};
let current = OFF;
const listeners = new Set();
function setStatus(changes) {
  current = { ...current, ...changes };
  listeners.forEach((listener) => listener());
}
const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useNeuraStatus() {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => OFF,
  );
}

// For the testing strip, e.g. "live, calibrating (2:10 left)" or "not reachable: ..."
export function describeNeura(s) {
  if (s.status === "off") return "off (camera and microphone off)";
  const parts = [];
  if (s.status === "connecting" || s.status === "waiting")
    parts.push("connecting…");
  if (s.status === "error") parts.push(s.error || "error");
  if (s.status === "live") {
    const left = s.calibrationLeftS;
    parts.push(
      s.calibrating
        ? `live, calibrating${left != null ? ` (${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} left)` : ""}`
        : "live",
    );
    const off = Object.entries(s.models ?? {})
      .filter(([name, on]) => !on && name !== "face_id")
      .map(([name]) => name);
    if (off.length) parts.push(`models off on the backend: ${off.join(", ")}`);
  }
  if (s.face === "failed") parts.push("face tracking failed");
  if (s.face === "loading") parts.push("face tracking loading");
  if (s.mic === "failed") parts.push("microphone failed");
  const d = s.cameraData;
  if (d) {
    const extra = [
      d.waiting && `${d.waiting} waiting`,
      d.dropped && `${d.dropped} dropped`,
    ].filter(Boolean);
    parts.push(
      d.refused
        ? "camera data refused by the server"
        : `camera data: ${d.saved} chunk${d.saved === 1 ? "" : "s"} saved${extra.length ? ` (${extra.join(", ")})` : ""}`,
    );
  }
  return parts.join("; ");
}

export default function NeuraConnection() {
  const { session, log } = useLogger();
  const sessionId = session?.sessionId;
  const camera = session?.consent?.camera === true;
  const mic = session?.consent?.mic === true;
  const cameraFeatures = camera && session?.consent?.cameraFeatures === true;
  const startEpochMs = session?.startEpochMs;

  useEffect(() => {
    if (!sessionId || !(camera || mic)) return;
    let link = null;
    let face = null;
    let cutter = null;
    let recorder = null;
    let streams = { camera: null, mic: null };
    const marker = (label) => log("marker", { target: "page", label });

    const startLink = () => {
      if (link) return;
      link = new NeuraLink({
        url: BACKEND_URL,
        getFrame: () => face?.latest() ?? null,
        makeCrop: (frame) => face?.crop(frame) ?? null,
        onStatus: ({ status, error, models, calibrating, calibrationLeftS }) =>
          setStatus({ status, error, models, calibrating, calibrationLeftS }),
        onPredictions: (list) => list.forEach(sendPrediction),
        onMarker: marker,
      });
      link.start();
    };

    const onMedia = (event) => {
      const next = {
        camera: event.detail?.camera ?? null,
        mic: event.detail?.mic ?? null,
      };
      if (next.camera !== streams.camera) {
        recorder?.stop(); // sends what it has
        recorder = null;
        face?.stop();
        face = null;
        setStatus({ face: "off" });
        if (next.camera && camera) {
          const tracker = (face = new FaceTracker());
          setStatus({ face: "loading" });
          tracker.start(next.camera).then(
            () => {
              if (face !== tracker) return;
              setStatus({ face: "on" });
              if (!cameraFeatures) return;
              recorder = new FeatureRecorder({
                sessionId,
                sessionT: () => nowEpochMs() - startEpochMs,
                getFrame: () => tracker.latest(),
                onStatus: (cameraData) => setStatus({ cameraData }),
                onMarker: marker,
              });
              recorder.start();
            },
            () => {
              if (face !== tracker) return;
              marker("face_tracking_failed");
              setStatus({ face: "failed" });
            },
          );
        }
      }
      if (next.mic !== streams.mic) {
        cutter?.stop();
        cutter = null;
        setStatus({ mic: "off" });
        if (next.mic && mic) {
          const sentences = (cutter = new SentenceCutter());
          setStatus({ mic: "on" });
          sentences
            .start(next.mic, (pcm) => link?.sendAudio(pcm))
            .catch(() => {
              if (cutter !== sentences) return;
              marker("microphone_failed");
              setStatus({ mic: "failed" });
            });
        }
      }
      streams = next;
      if (streams.camera || streams.mic) startLink();
      else if (link) {
        link.stop();
        link = null;
      }
    };

    window.addEventListener(MEDIA_EVENT, onMedia);
    return () => {
      window.removeEventListener(MEDIA_EVENT, onMedia);
      link?.stop();
      recorder?.stop();
      face?.stop();
      cutter?.stop();
      setStatus(OFF);
    };
  }, [sessionId, camera, mic, cameraFeatures, startEpochMs, log]);

  return null;
}
