// lib/neura/faceTracker.js
// Face tracking on the camera stream the study page already has (components/study/MediaControls.js):
// MediaPipe finds the face in every video frame, and the dashboard's FaceMetricsTracker
// (lib/face-tracking/metrics.js) turns it into the frames the backend's models need. Same
// MediaPipe version, model file and settings as the dashboard (lib/face-tracking/useFaceTracking.js).
// Runs in the browser only; nothing is shown and no picture is kept.
//
//   const tracker = new FaceTracker();
//   await tracker.start(stream);   throws if MediaPipe can't load (it comes from the internet)
//   tracker.latest()               the newest frame, or null
//   await tracker.crop(frame)      the face as a 160 x 160 JPEG (ArrayBuffer) for the emotion model
//   tracker.stop()

import { FaceMetricsTracker } from "../face-tracking/metrics.js";
import { FACE_CROP_SIZE, faceCropBox } from "../backend/protocol.js";

// Keep this version the same as @mediapipe/tasks-vision in package.json (and as the dashboard's).
const WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

export class FaceTracker {
  constructor() {
    this.metrics = new FaceMetricsTracker();
    this.frame = null;
    this.stopped = false;
  }

  async start(stream) {
    // A tiny invisible video on the page: some browsers don't decode a video that isn't on it
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.setAttribute("aria-hidden", "true");
    video.style.cssText =
      "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
    video.srcObject = stream;
    document.body.appendChild(video);
    this.video = video;
    video.play().catch(() => {});

    const vision = await import("@mediapipe/tasks-vision");
    const fileset = await vision.FilesetResolver.forVisionTasks(WASM_URL);
    const create = (delegate) =>
      vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: "VIDEO",
        numFaces: 1,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
      });
    let landmarker;
    try {
      landmarker = await create("GPU");
    } catch {
      landmarker = await create("CPU"); // older laptops
    }
    if (this.stopped) {
      landmarker.close();
      return;
    }
    this.landmarker = landmarker;

    let lastVideoTime = -1;
    const loop = () => {
      if (this.stopped) return;
      this.raf = requestAnimationFrame(loop);
      if (
        video.readyState < 2 ||
        !video.videoWidth ||
        video.currentTime === lastVideoTime
      )
        return;
      lastVideoTime = video.currentTime;
      const now = performance.now();
      const result = landmarker.detectForVideo(video, now);
      const blendshapes = {};
      for (const category of result.faceBlendshapes[0]?.categories ?? []) {
        blendshapes[category.categoryName] = category.score;
      }
      this.frame = this.metrics.update(
        now,
        result.faceLandmarks[0] ?? null,
        blendshapes,
        result.facialTransformationMatrixes[0]?.data ?? null,
        video.videoWidth,
        video.videoHeight,
      );
    };
    loop();
  }

  latest() {
    return this.frame;
  }

  // The face with a 10% margin, as the emotion model was trained (the raw video, not mirrored)
  crop(frame) {
    const box =
      frame && this.video
        ? faceCropBox(frame.landmarks, frame.videoWidth, frame.videoHeight)
        : null;
    if (!box) return Promise.resolve(null);
    if (!this.canvas) {
      this.canvas = document.createElement("canvas");
      this.canvas.width = this.canvas.height = FACE_CROP_SIZE;
    }
    const context = this.canvas.getContext("2d");
    context.fillStyle = "#000";
    context.fillRect(0, 0, FACE_CROP_SIZE, FACE_CROP_SIZE);
    context.drawImage(
      this.video,
      box.x,
      box.y,
      box.size,
      box.size,
      0,
      0,
      FACE_CROP_SIZE,
      FACE_CROP_SIZE,
    );
    return new Promise((resolve) =>
      this.canvas.toBlob(
        (blob) =>
          blob
            ? blob.arrayBuffer().then(resolve, () => resolve(null))
            : resolve(null),
        "image/jpeg",
        0.85,
      ),
    );
  }

  stop() {
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    this.landmarker?.close();
    this.landmarker = null;
    this.frame = null;
    if (this.video) {
      this.video.srcObject = null; // the stream itself belongs to MediaControls
      this.video.remove();
    }
  }
}
