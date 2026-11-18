// Face recognition before a session: who is in front of the camera?

const BACKEND_WS =
  process.env.NEXT_PUBLIC_BACKEND_WS || "ws://localhost:8000/ws/session";
const BACKEND_KEY = process.env.NEXT_PUBLIC_BACKEND_KEY || "";
const BACKEND_HTTP = BACKEND_WS.replace(/^ws/, "http").replace(
  /\/ws\/session\/?$/,
  "",
);

const SIZE = 112;
const TEMPLATE = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function pixel(landmarks, index, width, height) {
  return [landmarks[index].x * width, landmarks[index].y * height];
}

function middle(a, b) {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

export function fivePoints(landmarks, width, height) {
  if (!landmarks || landmarks.length < 468) return null;
  const p = (index) => pixel(landmarks, index, width, height);
  const eyeA = landmarks.length >= 478 ? p(468) : middle(p(33), p(133));
  const eyeB = landmarks.length >= 478 ? p(473) : middle(p(362), p(263));
  const [eyeLeft, eyeRight] = eyeA[0] < eyeB[0] ? [eyeA, eyeB] : [eyeB, eyeA];
  const [mouthLeft, mouthRight] =
    p(61)[0] < p(291)[0] ? [p(61), p(291)] : [p(291), p(61)];
  return [eyeLeft, eyeRight, p(1), mouthLeft, mouthRight];
}

export function similarityTransform(from, to) {
  const n = from.length;
  const mean = (points, axis) =>
    points.reduce((sum, point) => sum + point[axis], 0) / n;
  const fx = mean(from, 0);
  const fy = mean(from, 1);
  const tox = mean(to, 0);
  const toy = mean(to, 1);
  let dot = 0;
  let cross = 0;
  let norm = 0;
  for (let i = 0; i < n; i++) {
    const x = from[i][0] - fx;
    const y = from[i][1] - fy;
    const u = to[i][0] - tox;
    const v = to[i][1] - toy;
    dot += x * u + y * v;
    cross += x * v - y * u;
    norm += x * x + y * y;
  }
  const a = dot / norm;
  const b = cross / norm;
  return { a, b, tx: tox - (a * fx - b * fy), ty: toy - (b * fx + a * fy) };
}

export function goodForRecognition(points) {
  const [eyeLeft, eyeRight, nose, mouthLeft, mouthRight] = points;
  const eyeDistance = Math.hypot(
    eyeRight[0] - eyeLeft[0],
    eyeRight[1] - eyeLeft[1],
  );
  if (eyeDistance < 30) return false; // too far from the camera
  const across = (nose[0] - eyeLeft[0]) / (eyeRight[0] - eyeLeft[0]);
  const eyesY = (eyeLeft[1] + eyeRight[1]) / 2;
  const down = (nose[1] - eyesY) / ((mouthLeft[1] + mouthRight[1]) / 2 - eyesY);
  return across > 0.3 && across < 0.7 && down > 0.25 && down < 0.75;
}

export function drawAlignedFace(context, video, points) {
  const m = similarityTransform(points, TEMPLATE);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = "#000";
  context.fillRect(0, 0, SIZE, SIZE);
  context.imageSmoothingQuality = "high";
  context.setTransform(m.a, m.b, -m.b, m.a, m.tx, m.ty);
  context.drawImage(video, 0, 0);
  context.setTransform(1, 0, 0, 1, 0, 0);
}

export async function identifyFace({
  frameRef,
  videoRef,
  participant,
  signal,
  count = 5,
  gapMs = 250,
  timeoutMs = 15000,
}) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const context = canvas.getContext("2d");
  const images = [];
  const started = performance.now();
  let lastTaken = -Infinity;
  while (images.length < count && performance.now() - started < timeoutMs) {
    await sleep(80);
    if (signal?.aborted)
      throw new DOMException("Identification stopped", "AbortError");
    const now = performance.now();
    const frame = frameRef.current;
    const video = videoRef.current;
    if (
      now - lastTaken < gapMs ||
      !frame?.landmarks ||
      !video ||
      now - frame.t > 200
    )
      continue;
    if (frame.eyesClosed) continue;
    const points = fivePoints(
      frame.landmarks,
      frame.videoWidth,
      frame.videoHeight,
    );
    if (!points || !goodForRecognition(points)) continue;
    drawAlignedFace(context, video, points);
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.95),
    );
    if (blob) {
      images.push(blob);
      lastTaken = now;
    }
  }
  if (images.length < 2) {
    return {
      status: "unclear",
      message: "The face was not clear enough to recognise.",
    };
  }

  const form = new FormData();
  images.forEach((blob, index) =>
    form.append("files", blob, `face-${index}.jpg`),
  );
  form.append("participant", participant || "");
  const url = `${BACKEND_HTTP}/identify${BACKEND_KEY ? `?key=${encodeURIComponent(BACKEND_KEY)}` : ""}`;
  try {
    const response = await fetch(url, { method: "POST", body: form, signal });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        status: "error",
        message: body.detail || `The backend answered ${response.status}`,
      };
    }
    return body;
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    return {
      status: "error",
      message: "Could not reach the backend for face recognition.",
    };
  }
}
