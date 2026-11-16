export const THRESHOLDS = {
  /** Eyes count as closed below this share of the calibrated openness */
  closeRatio: 0.6,
  /** ...and as open again above this (hysteresis avoids flicker) */
  reopenRatio: 0.7,
  /** A closure this short is a blink; longer ones only count as eyes-closed time */
  blinkMinMs: 40,
  blinkMaxMs: 600,
  /** Jaw-open score and duration that count as a yawn */
  yawnJawOpen: 0.55,
  yawnMinMs: 1500,
  /** Downward head movement (degrees) and duration that count as a nod */
  nodPitchDeg: 12,
  nodReturnDeg: 6,
  nodMinMs: 250,
  nodMaxMs: 3000,
  /** Head pose and eye limits for "gaze on screen" */
  gazeYawDeg: 25,
  gazePitchDeg: 20,
  gazeEyeSideways: 0.7,
  gazeEyeVertical: 0.8,
};

const WINDOW_MS = 60_000;
const CONFIDENCE_WINDOW_MS = 3_000;
const DEFAULT_EAR = 0.28;

// MediaPipe face mesh indices: [outer corner, upper 1, upper 2, inner corner, lower 2, lower 1]
const EYE_A = [33, 160, 158, 133, 153, 144];
const EYE_B = [362, 385, 387, 263, 373, 380];

function eyeAspectRatio(lm, idx, w, h) {
  const d = (a, b) =>
    Math.hypot((lm[a].x - lm[b].x) * w, (lm[a].y - lm[b].y) * h);
  const width = d(idx[0], idx[3]);
  if (width === 0) return 0;
  return (d(idx[1], idx[5]) + d(idx[2], idx[4])) / (2 * width);
}

/** Head angles in degrees from a column-major 4x4 transform. */
export function headAngles(m) {
  // Normalise the rotation columns, because the matrix also carries scale.
  const sx = Math.hypot(m[0], m[1], m[2]) || 1;
  const sy = Math.hypot(m[4], m[5], m[6]) || 1;
  const sz = Math.hypot(m[8], m[9], m[10]) || 1;
  const r00 = m[0] / sx;
  const r10 = m[1] / sx;
  const r20 = m[2] / sx;
  const r21 = m[6] / sy;
  const r22 = m[10] / sz;
  const deg = 180 / Math.PI;
  return {
    pitch: Math.atan2(r21, r22) * deg, // positive = head tilted down
    yaw: Math.atan2(-r20, Math.hypot(r00, r10)) * deg,
    roll: Math.atan2(r10, r00) * deg,
  };
}

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

const round1 = (v) => Math.round(v * 10) / 10;

export class FaceMetricsTracker {
  samples = [];
  blinkTimes = [];
  events = [];
  startedAt = 0;
  baselineEar = DEFAULT_EAR;
  basePitch = 0;
  baseYaw = 0;
  baseRoll = 0;
  calibrating = false;
  calib = { ear: [], pitch: [], yaw: [], roll: [] };
  closedSince = null;
  jawOpenSince = null;
  yawnCounted = false;
  nodSince = null;
  yawnCount = 0;
  nodCount = 0;
  last = null;

  /** Forget everything, including calibration. Call when a new session starts. */
  reset() {
    this.samples = [];
    this.blinkTimes = [];
    this.events = [];
    this.startedAt = 0;
    this.baselineEar = DEFAULT_EAR;
    this.basePitch = this.baseYaw = this.baseRoll = 0;
    this.calibrating = false;
    this.closedSince = this.jawOpenSince = this.nodSince = null;
    this.yawnCounted = false;
    this.yawnCount = this.nodCount = 0;
    this.last = null;
  }

  beginCalibration() {
    this.calibrating = true;
    this.calib = { ear: [], pitch: [], yaw: [], roll: [] };
  }

  /** Returns false if too few frames were collected and the defaults were kept. */
  endCalibration() {
    this.calibrating = false;
    const ok = this.calib.ear.length >= 20;
    if (ok) {
      // The median ignores the blinks that happen during calibration.
      this.baselineEar = median(this.calib.ear) || DEFAULT_EAR;
      this.basePitch = median(this.calib.pitch);
      this.baseYaw = median(this.calib.yaw);
      this.baseRoll = median(this.calib.roll);
    }
    // Counting starts after calibration.
    this.samples = [];
    this.blinkTimes = [];
    this.events = [];
    this.yawnCount = this.nodCount = 0;
    this.closedSince = this.jawOpenSince = this.nodSince = null;
    this.startedAt = 0;
    return ok;
  }

  getBaseline() {
    return {
      ear: this.baselineEar,
      pitch: this.basePitch,
      yaw: this.baseYaw,
      roll: this.baseRoll,
    };
  }

  /** Blinks, yawns and nods detected so far (most recent 5000). */
  getEvents() {
    return this.events;
  }

  addEvent(event) {
    this.events.push(event);
    if (this.events.length > 5000) this.events.shift();
  }

  /** Process one video frame   ,  Pass landmarks = null when no face was found. */
  update(t, landmarks, blendshapes, matrix, videoWidth, videoHeight) {
    if (!this.startedAt) this.startedAt = t;
    const frame = {
      t,
      videoWidth,
      videoHeight,
      landmarks,
      blendshapes,
      matrix,
      ear: 0,
      openness: 0,
      eyesClosed: false,
      gazeOnScreen: false,
      pitch: this.last?.pitch ?? 0,
      yaw: this.last?.yaw ?? 0,
      roll: this.last?.roll ?? 0,
    };

    if (landmarks && landmarks.length >= 468) {
      const ear =
        (eyeAspectRatio(landmarks, EYE_A, videoWidth, videoHeight) +
          eyeAspectRatio(landmarks, EYE_B, videoWidth, videoHeight)) /
        2;
      frame.ear = ear;

      let raw = { pitch: 0, yaw: 0, roll: 0 };
      if (matrix && matrix.length >= 16) raw = headAngles(matrix);
      if (this.calibrating) {
        this.calib.ear.push(ear);
        this.calib.pitch.push(raw.pitch);
        this.calib.yaw.push(raw.yaw);
        this.calib.roll.push(raw.roll);
      }
      frame.pitch = raw.pitch - this.basePitch;
      frame.yaw = raw.yaw - this.baseYaw;
      frame.roll = raw.roll - this.baseRoll;

      const ratio = ear / this.baselineEar;
      frame.openness = Math.max(0, Math.min(1, ratio));

      // Eyes closed, with hysteresis
      const wasClosed = this.closedSince !== null;
      const closed = wasClosed
        ? ratio < THRESHOLDS.reopenRatio
        : ratio < THRESHOLDS.closeRatio;
      if (closed && !wasClosed) this.closedSince = t;
      if (!closed && wasClosed) {
        const duration = t - this.closedSince;
        if (
          duration >= THRESHOLDS.blinkMinMs &&
          duration <= THRESHOLDS.blinkMaxMs
        ) {
          this.blinkTimes.push(t);
          this.addEvent({ type: "blink", t, durationMs: duration });
        }
        this.closedSince = null;
      }
      frame.eyesClosed = closed;

      // Yawn: jaw held wide open
      const jawOpen = blendshapes.jawOpen ?? 0;
      if (jawOpen > THRESHOLDS.yawnJawOpen) {
        if (this.jawOpenSince === null) this.jawOpenSince = t;
        if (
          !this.yawnCounted &&
          t - this.jawOpenSince >= THRESHOLDS.yawnMinMs
        ) {
          this.yawnCounted = true;
          this.yawnCount += 1;
          this.addEvent({ type: "yawn", t, durationMs: t - this.jawOpenSince });
        }
      } else {
        this.jawOpenSince = null;
        this.yawnCounted = false;
      }

      if (this.nodSince === null) {
        if (frame.pitch > THRESHOLDS.nodPitchDeg) this.nodSince = t;
      } else if (frame.pitch < THRESHOLDS.nodReturnDeg) {
        const duration = t - this.nodSince;
        if (
          duration >= THRESHOLDS.nodMinMs &&
          duration <= THRESHOLDS.nodMaxMs
        ) {
          this.nodCount += 1;
          this.addEvent({ type: "nod", t, durationMs: duration });
        }
        this.nodSince = null;
      }

      const b = blendshapes;
      const sideways = Math.max(b.eyeLookOutLeft ?? 0, b.eyeLookOutRight ?? 0);
      const vertical = Math.max(
        b.eyeLookUpLeft ?? 0,
        b.eyeLookUpRight ?? 0,
        b.eyeLookDownLeft ?? 0,
        b.eyeLookDownRight ?? 0,
      );
      frame.gazeOnScreen =
        !closed &&
        Math.abs(frame.yaw) < THRESHOLDS.gazeYawDeg &&
        Math.abs(frame.pitch) < THRESHOLDS.gazePitchDeg &&
        sideways < THRESHOLDS.gazeEyeSideways &&
        vertical < THRESHOLDS.gazeEyeVertical;
    } else {
      frame.landmarks = null;
      // A lost face ends any open episode without counting it.
      this.closedSince = this.jawOpenSince = this.nodSince = null;
      this.yawnCounted = false;
    }

    this.samples.push({
      t,
      face: frame.landmarks !== null,
      closed: frame.eyesClosed,
      onScreen: frame.gazeOnScreen,
    });
    while (this.samples.length && t - this.samples[0].t > WINDOW_MS)
      this.samples.shift();
    while (this.blinkTimes.length && t - this.blinkTimes[0] > WINDOW_MS)
      this.blinkTimes.shift();

    this.last = frame;
    return frame;
  }

  snapshot(t, lighting) {
    const withFace = this.samples.filter((s) => s.face);
    const recent = this.samples.filter((s) => t - s.t <= CONFIDENCE_WINDOW_MS);
    const recentFace = recent.filter((s) => s.face).length;
    const span =
      recent.length > 1
        ? (recent[recent.length - 1].t - recent[0].t) / 1000
        : 0;
    const share = (count) =>
      withFace.length ? (count / withFace.length) * 100 : 0;

    // Scale the blink count to a full minute; wait 10 s before trusting it.
    const observedMs = Math.min(WINDOW_MS, t - this.startedAt);
    const blinksPerMinute =
      observedMs >= 10_000
        ? Math.round((this.blinkTimes.length * 60_000) / observedMs)
        : 0;

    const last = this.last;
    return {
      faceDetected: !!last?.landmarks && t - last.t < 500,
      trackingConfidence: recent.length
        ? round1((recentFace / recent.length) * 100)
        : 0,
      frameRate: span > 0 ? Math.round((recent.length - 1) / span) : 0,
      lighting,
      blinksPerMinute,
      eyesClosed: round1(share(withFace.filter((s) => s.closed).length)),
      eyeOpenness: Math.round((last?.openness ?? 0) * 100),
      gazeOnScreen: Math.round(
        share(withFace.filter((s) => s.onScreen).length),
      ),
      headPitch: round1(last?.pitch ?? 0),
      headYaw: round1(last?.yaw ?? 0),
      headRoll: round1(last?.roll ?? 0),
      yawnCount: this.yawnCount,
      nodCount: this.nodCount,
    };
  }
}
