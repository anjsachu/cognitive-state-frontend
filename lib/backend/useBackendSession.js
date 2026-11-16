"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FACE_CROP_SIZE,
  FRAME_INTERVAL_S,
  SAMPLE_RATE,
  TAG_AUDIO,
  TAG_FACE,
  Resampler,
  UtteranceDetector,
  blendNames,
  buildFrameMessage,
  faceCropBox,
  floatToPcm16,
  tagged,
  toPercent,
} from "./protocol";

// Set NEXT_PUBLIC_BACKEND_WS in .env.local when the backend is not on this computer.
const BACKEND_WS =
  process.env.NEXT_PUBLIC_BACKEND_WS || "ws://localhost:8000/ws/session";
// Must match ACCESS_KEY on the backend. Leave it unset on your own computer.
const BACKEND_KEY = process.env.NEXT_PUBLIC_BACKEND_KEY || "";
const BACKEND_URL = BACKEND_KEY
  ? `${BACKEND_WS}?key=${encodeURIComponent(BACKEND_KEY)}`
  : BACKEND_WS;
const FACE_CROP_MS = 700; // one face image to the emotion model every 0.7 s
const HISTORY_LENGTH = 60;
const LEVEL_BARS = 34; // bars in the vocal activity display

// Runs on the audio thread and passes the microphone samples to the page.
const CAPTURE_WORKLET = `
class NeuraCapture extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) this.port.postMessage(channel.slice(0));
    return true;
  }
}
registerProcessor("neura-capture", NeuraCapture);
`;

const EMPTY = {
  status: "off", // off | connecting | waiting | live | error
  error: "",
  models: null,
  cognitive: null,
  scoreHistory: [],
  emotions: { face: null, voice: null, combined: null },
  fused: null,
  speaking: false,
  loudness: -60,
  levels: [], // recent loudness values (dB), newest last, for the vocal activity bars
  micReady: false,
  latency: null,
  micError: "",
  markers: [], // researcher notes confirmed by the backend
};

/**
 * Connects the dashboard to the Python backend while `active` is true.
 *
 * Sends: face measurements 10 times per second (alertness and engagement),
 * a face image every 0.7 s (face emotion) and each spoken utterance (voice
 * emotion). Receives the predictions and returns them as React state.
 */
export function useBackendSession({
  active,
  participantId,
  frameRef,
  videoRef,
}) {
  const [data, setData] = useState(EMPTY);
  const socketRef = useRef(null);

  useEffect(() => {
    if (!active) return;
    let closed = false;
    let started = false; // true once the backend confirmed the session
    let startSent = false;
    let t0 = 0;
    let nextSample = 0;
    let lastCrop = 0;
    const cropSentAt = []; // send times, to measure the round trip
    const patch = (changes) =>
      !closed && setData((previous) => ({ ...previous, ...changes }));

    setData({ ...EMPTY, status: "connecting" });

    // ---- connection -----------------------------------------------------
    const ws = new WebSocket(BACKEND_URL);
    socketRef.current = ws;
    ws.binaryType = "arraybuffer";
    ws.onopen = () => patch({ status: "waiting" });
    ws.onerror = () =>
      patch({
        status: "error",
        error: "Cannot reach the backend. Is uvicorn running on port 8000?",
      });
    ws.onclose = (event) => {
      if (closed) return;
      // Code 1008 means the backend refused us and says why (address or access key)
      const reason =
        event.code === 1008
          ? `Backend refused the connection: ${event.reason || "not allowed"}`
          : "The connection to the backend was lost.";
      setData((previous) => ({
        ...previous,
        status: "error",
        error:
          event.code !== 1008 && previous.status === "error" && previous.error
            ? previous.error
            : reason,
      }));
    };
    ws.onmessage = (event) => {
      if (closed || typeof event.data !== "string") return;
      const message = JSON.parse(event.data);
      if (message.type === "ready") {
        patch({ models: message.models });
      } else if (message.type === "started") {
        started = true;
        t0 = performance.now();
        nextSample = 0;
        patch({ status: "live" });
      } else if (message.type === "cognitive") {
        setData((previous) => {
          const scores = message.scores;
          const point = scores
            ? {
                focus: Math.round(scores.focus),
                drowsiness: Math.round(scores.drowsiness),
                frustration: Math.round(scores.frustration),
              }
            : null;
          return {
            ...previous,
            cognitive: message,
            scoreHistory: point
              ? [...previous.scoreHistory.slice(-(HISTORY_LENGTH - 1)), point]
              : previous.scoreHistory,
          };
        });
      } else if (message.type === "face_emotion") {
        const sentAt = cropSentAt.shift();
        setData((previous) => ({
          ...previous,
          emotions: {
            ...previous.emotions,
            face: toPercent(message.probabilities),
          },
          latency: sentAt
            ? Math.round(performance.now() - sentAt)
            : previous.latency,
        }));
      } else if (message.type === "face_skipped") {
        cropSentAt.shift(); // the server was busy, so this image got no result
      } else if (message.type === "marker") {
        setData((previous) => ({
          ...previous,
          markers: [...previous.markers, message],
        }));
      } else if (message.type === "voice_emotion") {
        if (message.speech) {
          setData((previous) => ({
            ...previous,
            emotions: {
              ...previous.emotions,
              voice: toPercent(message.probabilities),
            },
          }));
        }
      } else if (message.type === "emotion_fused") {
        setData((previous) => ({
          ...previous,
          fused: message,
          emotions: {
            ...previous.emotions,
            combined: toPercent(message.probabilities),
          },
        }));
      }
    };
    const canSend = () => ws.readyState === WebSocket.OPEN;

    // ---- face measurements and face images --------------------------------
    const cropCanvas = document.createElement("canvas");
    cropCanvas.width = cropCanvas.height = FACE_CROP_SIZE;
    const cropContext = cropCanvas.getContext("2d");

    function sendFaceCrop(frame, video) {
      const box = faceCropBox(
        frame.landmarks,
        frame.videoWidth,
        frame.videoHeight,
      );
      if (!box || !cropContext) return;
      // The raw video is used here, not the mirrored picture on screen.
      cropContext.fillStyle = "#000";
      cropContext.fillRect(0, 0, FACE_CROP_SIZE, FACE_CROP_SIZE);
      cropContext.drawImage(
        video,
        box.x,
        box.y,
        box.size,
        box.size,
        0,
        0,
        FACE_CROP_SIZE,
        FACE_CROP_SIZE,
      );
      cropCanvas.toBlob(
        async (blob) => {
          if (!blob || closed || !canSend()) return;
          cropSentAt.push(performance.now());
          ws.send(tagged(TAG_FACE, await blob.arrayBuffer()));
        },
        "image/jpeg",
        0.85,
      );
    }

    const timer = window.setInterval(() => {
      if (!canSend()) return;
      const now = performance.now();
      const frame = frameRef.current;

      if (!started) {
        // The session starts with the first tracked face, which tells us the
        // names of the 52 movement scores.
        const names = blendNames(frame);
        if (names && !startSent) {
          startSent = true;
          ws.send(
            JSON.stringify({
              type: "start",
              participant: participantId,
              bs_names: names,
            }),
          );
        }
        return;
      }

      // Exactly 10 samples per second, the rate the models were trained on
      const t = (now - t0) / 1000;
      if (t >= nextSample) {
        nextSample = Math.max(nextSample + FRAME_INTERVAL_S, t);
        ws.send(
          JSON.stringify(
            buildFrameMessage(frame, Math.round(t * 1000) / 1000, 300, now),
          ),
        );
      }

      // Face image for the emotion model. Skipped if the connection is backed up.
      const video = videoRef.current;
      const fresh = frame && frame.landmarks && now - frame.t < 300;
      if (
        fresh &&
        video &&
        now - lastCrop >= FACE_CROP_MS &&
        cropSentAt.length < 3 &&
        ws.bufferedAmount < 500_000
      ) {
        lastCrop = now;
        sendFaceCrop(frame, video);
      }
    }, 20);

    // ---- microphone -----------------------------------------------------------
    let micStream = null;
    let audioContext = null;
    let workletUrl = "";
    let lastLevelUpdate = 0;

    async function startMicrophone() {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
          },
          video: false,
        });
        if (closed)
          return micStream.getTracks().forEach((track) => track.stop());
        const AudioContextClass =
          window.AudioContext || window.webkitAudioContext;
        audioContext = new AudioContextClass({ sampleRate: SAMPLE_RATE });
        workletUrl = URL.createObjectURL(
          new Blob([CAPTURE_WORKLET], { type: "application/javascript" }),
        );
        await audioContext.audioWorklet.addModule(workletUrl);
        if (closed) return;
        const source = audioContext.createMediaStreamSource(micStream);
        const capture = new AudioWorkletNode(audioContext, "neura-capture");
        const resampler = new Resampler(audioContext.sampleRate);
        const detector = new UtteranceDetector();
        patch({ micReady: true });
        capture.port.onmessage = (event) => {
          if (closed) return;
          for (const utterance of detector.push(
            resampler.process(event.data),
          )) {
            if (started && canSend())
              ws.send(tagged(TAG_AUDIO, floatToPcm16(utterance).buffer));
          }
          const now = performance.now();
          if (now - lastLevelUpdate >= 200) {
            lastLevelUpdate = now;
            const level = Math.round(detector.levelDb * 10) / 10;
            setData((previous) => ({
              ...previous,
              speaking: detector.speaking,
              loudness: level,
              levels: [...previous.levels.slice(-(LEVEL_BARS - 1)), level],
            }));
          }
        };
        source.connect(capture);
        // Nothing is connected to the speakers, so the microphone is not played back.
      } catch (error) {
        const name = error instanceof DOMException ? error.name : "";
        patch({
          micError:
            name === "NotAllowedError"
              ? "Microphone access was blocked, so voice emotion is off."
              : `Microphone could not start: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    }
    startMicrophone();

    return () => {
      closed = true;
      window.clearInterval(timer);
      micStream?.getTracks().forEach((track) => track.stop());
      audioContext?.close().catch(() => {});
      if (workletUrl) URL.revokeObjectURL(workletUrl);
      ws.close();
      socketRef.current = null;
      setData(EMPTY);
    };
    // participantId is read once when the session starts
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, frameRef, videoRef]);

  /** Saves a researcher's note with its time in the session log. Returns false if not connected. */
  const sendMarker = useCallback((note) => {
    const ws = socketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify({ type: "marker", note }));
    return true;
  }, []);

  return useMemo(() => ({ ...data, sendMarker }), [data, sendMarker]);
}

/**
 * Puts the backend's results into the dashboard's snapshot object. While the
 * models are still calibrating, the three state scores are null and the panel
 * shows a countdown instead.
 */
export function mergeBackendData(snapshot, backend, active) {
  if (!active) return snapshot;
  const scores = backend.cognitive?.scores;
  const blank = {
    focus: undefined,
    drowsiness: undefined,
    frustration: undefined,
  };
  const offset = snapshot.history.length - backend.scoreHistory.length;
  const history = snapshot.history.map((point, index) => ({
    ...point,
    ...(backend.scoreHistory[index - offset] ?? blank),
  }));
  return {
    ...snapshot,
    focus: scores ? Math.round(scores.focus) : null,
    drowsiness: scores ? Math.round(scores.drowsiness) : null,
    frustration: scores ? Math.round(scores.frustration) : null,
    speaking: backend.speaking,
    loudness: backend.loudness,
    latency: backend.latency ?? "—",
    history,
  };
}
