"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FaceMetricsTracker } from "./metrics";

// Keep this version the same as @mediapipe/tasks-vision in package.json.
const WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

const PUBLISH_MS = 250; // how often the panels get new numbers
const HISTORY_MS = 1000; // one chart point per second
const HISTORY_LENGTH = 60;

function describeError(error) {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError")
    return "Camera access was blocked. Allow the camera for this site in the browser's address bar, then try again.";
  if (name === "NotFoundError") return "No camera was found on this device.";
  if (name === "NotReadableError")
    return "The camera is in use by another application. Close it and try again.";
  const message = error instanceof Error ? error.message : String(error);
  return `Face tracking could not start: ${message}`;
}

export function useFaceTracking(active) {
  const videoRef = useRef(null);
  const frameRef = useRef(null);
  const connectionsRef = useRef(null);
  const trackerRef = useRef(null);
  if (trackerRef.current === null)
    trackerRef.current = new FaceMetricsTracker();

  const [status, setStatus] = useState("off");
  const [error, setError] = useState("");
  const [metrics, setMetrics] = useState(null);
  const [history, setHistory] = useState([]);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!active) return;
    const tracker = trackerRef.current;
    let cancelled = false;
    let raf = 0;
    let stream = null;
    let landmarker = null;

    const originalConsoleError = console.error;
    console.error = (...args) => {
      if (typeof args[0] === "string" && args[0].startsWith("INFO:")) return;
      originalConsoleError(...args);
    };
    tracker.reset();
    setStatus("loading");
    setError("");
    setMetrics(null);
    setHistory([]);

    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(
            "this browser cannot access the camera (the page must be on HTTPS or localhost)",
          );
        }
        // Ask for the camera and load the model at the same time.
        const [cameraStream, vision] = await Promise.all([
          navigator.mediaDevices.getUserMedia({
            video: {
              width: { ideal: 1280 },
              height: { ideal: 720 },
              facingMode: "user",
            },
            audio: false,
          }),
          import("@mediapipe/tasks-vision"),
        ]);
        stream = cameraStream;
        if (cancelled) return;

        const fileset = await vision.FilesetResolver.forVisionTasks(WASM_URL);
        const create = (delegate) =>
          vision.FaceLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: MODEL_URL, delegate },
            runningMode: "VIDEO",
            numFaces: 1,
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: true,
          });
        try {
          landmarker = await create("GPU");
        } catch {
          landmarker = await create("CPU"); // older lap
        }
        if (cancelled) return;

        const F = vision.FaceLandmarker;
        connectionsRef.current = {
          tesselation: F.FACE_LANDMARKS_TESSELATION,
          leftEye: F.FACE_LANDMARKS_LEFT_EYE,
          rightEye: F.FACE_LANDMARKS_RIGHT_EYE,
          leftEyebrow: F.FACE_LANDMARKS_LEFT_EYEBROW,
          rightEyebrow: F.FACE_LANDMARKS_RIGHT_EYEBROW,
          leftIris: F.FACE_LANDMARKS_LEFT_IRIS,
          rightIris: F.FACE_LANDMARKS_RIGHT_IRIS,
          lips: F.FACE_LANDMARKS_LIPS,
          faceOval: F.FACE_LANDMARKS_FACE_OVAL,
        };

        setStatus("running");
        loop();
      } catch (err) {
        if (cancelled) return;
        setError(describeError(err));
        setStatus("error");
      }
    }

    // A tiny canvas for measuring how bright the picture is.
    const lightCanvas = document.createElement("canvas");
    lightCanvas.width = 32;
    lightCanvas.height = 18;
    const lightContext = lightCanvas.getContext("2d", {
      willReadFrequently: true,
    });
    let lighting = 0;

    function measureLighting(video) {
      if (!lightContext) return;
      lightContext.drawImage(video, 0, 0, 32, 18);
      const pixels = lightContext.getImageData(0, 0, 32, 18).data;
      let sum = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        sum +=
          0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
      }
      lighting = Math.round((sum / (pixels.length / 4) / 255) * 100);
    }

    let lastVideoTime = -1;
    let lastPublish = 0;
    let lastHistory = 0;

    function loop() {
      if (cancelled) return;
      raf = requestAnimationFrame(loop);
      const video = videoRef.current;
      if (!video || !landmarker || !stream) return;

      // Re-attach after the video element was re-created (for example a tab switch).
      if (video.srcObject !== stream) {
        video.srcObject = stream;
        video.play().catch(() => {});
        return;
      }
      if (video.readyState < 2 || !video.videoWidth) return;

      const now = performance.now();
      if (video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        const result = landmarker.detectForVideo(video, now);
        const landmarks = result.faceLandmarks[0] ?? null;
        const blendshapes = {};
        for (const category of result.faceBlendshapes[0]?.categories ?? []) {
          blendshapes[category.categoryName] = category.score;
        }
        const matrix = result.facialTransformationMatrixes[0]?.data ?? null;
        frameRef.current = tracker.update(
          now,
          landmarks,
          blendshapes,
          matrix,
          video.videoWidth,
          video.videoHeight,
        );
      }

      if (now - lastPublish >= PUBLISH_MS) {
        lastPublish = now;
        setMetrics(tracker.snapshot(now, lighting));
      }
      if (now - lastHistory >= HISTORY_MS) {
        lastHistory = now;
        measureLighting(video);
        const frame = frameRef.current;
        if (frame?.landmarks) {
          const point = {
            eyeOpenness: Math.round(frame.openness * 100),
            headPitch: Math.round(frame.pitch * 10) / 10,
            headYaw: Math.round(frame.yaw * 10) / 10,
            headRoll: Math.round(frame.roll * 10) / 10,
          };
          setHistory((items) => [...items.slice(-(HISTORY_LENGTH - 1)), point]);
        }
      }
    }

    start();

    return () => {
      cancelled = true;
      console.error = originalConsoleError;
      console.error = originalConsoleError;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((track) => track.stop());
      landmarker?.close();
      frameRef.current = null;
      const video = videoRef.current;
      if (video) video.srcObject = null;
      setStatus("off");
    };
  }, [active, attempt]);

  const beginCalibration = useCallback(
    () => trackerRef.current?.beginCalibration(),
    [],
  );
  const endCalibration = useCallback(
    () => trackerRef.current?.endCalibration() ?? false,
    [],
  );
  const getEvents = useCallback(
    () => trackerRef.current?.getEvents() ?? [],
    [],
  );
  /** Try again after an error (for example after the user allowed the camera). */
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  return {
    videoRef,
    frameRef,
    connectionsRef,
    status,
    error,
    metrics,
    history,
    beginCalibration,
    endCalibration,
    getEvents,
    retry,
  };
}

export function mergeFaceData(snapshot, metrics, history) {
  if (!metrics) return snapshot;
  const blank = {
    eyeOpenness: undefined,
    headPitch: undefined,
    headYaw: undefined,
    headRoll: undefined,
  };
  const offset = snapshot.history.length - history.length;
  const mergedHistory = snapshot.history.map((point, index) => ({
    ...point,
    ...(history[index - offset] ?? blank),
  }));
  return { ...snapshot, ...metrics, history: mergedHistory };
}
