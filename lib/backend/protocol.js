export const LANDMARK_IDS = [
  362,
  385,
  387,
  263,
  373,
  380, // left eye
  33,
  160,
  158,
  133,
  153,
  144, // right eye
  13,
  14,
  82,
  87,
  312,
  317, // inner lips
  78,
  308, // mouth corners
];

export const EMOTIONS = [
  "angry",
  "disgust",
  "fear",
  "happy",
  "sad",
  "surprise",
  "neutral",
];
export const FRAME_INTERVAL_S = 0.1; // the models were trained on 10 frames per second
export const FACE_CROP_SIZE = 160; // input size of the face emotion model
export const SAMPLE_RATE = 16000; // sample rate of the voice model
export const TAG_FACE = 1;
export const TAG_AUDIO = 2;

/** The 52 blendshape names in the model's own order, or null if not known yet. */
export function blendNames(frame) {
  const names = frame ? Object.keys(frame.blendshapes) : [];
  return names.length === 52 ? names : null;
}

/** One "frame" message for the alertness and engagement models. */
export function buildFrameMessage(
  frame,
  t,
  maxAgeMs = 300,
  now = frame ? frame.t : 0,
) {
  const usable =
    frame &&
    frame.landmarks &&
    frame.matrix &&
    Object.keys(frame.blendshapes).length === 52 &&
    now - frame.t <= maxAgeMs;
  if (!usable) {
    return {
      type: "frame",
      t,
      w: frame?.videoWidth ?? 0,
      h: frame?.videoHeight ?? 0,
      face: false,
    };
  }
  const lm = frame.landmarks;
  return {
    type: "frame",
    t,
    w: frame.videoWidth,
    h: frame.videoHeight,
    face: true,
    pts: LANDMARK_IDS.map((i) => [lm[i].x, lm[i].y]),
    matrix: Array.from(frame.matrix),
    bs: Object.values(frame.blendshapes),
  };
}

/**
 * Square box around the face with a margin on each side, in video pixels.
 * Training images were cut the same way (face box plus 10%).
 */
export function faceCropBox(landmarks, videoWidth, videoHeight, margin = 0.1) {
  if (!landmarks || !videoWidth || !videoHeight) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < Math.min(landmarks.length, 468); i++) {
    const x = landmarks[i].x * videoWidth;
    const y = landmarks[i].y * videoHeight;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const size = Math.max(maxX - minX, maxY - minY) * (1 + 2 * margin);
  if (!(size > 20)) return null; // face too small to be useful
  return {
    x: (minX + maxX) / 2 - size / 2,
    y: (minY + maxY) / 2 - size / 2,
    size,
  };
}

/** Puts the one-byte tag in front of binary data. */
export function tagged(tag, buffer) {
  const body = new Uint8Array(buffer);
  const out = new Uint8Array(body.length + 1);
  out[0] = tag;
  out.set(body, 1);
  return out;
}

export function floatToPcm16(samples) {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    out[i] = v < 0 ? v * 32768 : v * 32767;
  }
  return out;
}

/** Probabilities (0 to 1) -> whole percentages for the bars. */
export function toPercent(probabilities) {
  if (!probabilities) return null;
  const out = {};
  for (const name of EMOTIONS)
    out[name] = Math.round((probabilities[name] ?? 0) * 100);
  return out;
}

/** Converts microphone audio to 16 kHz when the browser records at another rate. */
export class Resampler {
  constructor(fromRate, toRate = SAMPLE_RATE) {
    this.step = fromRate / toRate; // input samples per output sample
    this.position = 0;
    this.sum = 0;
    this.count = 0;
  }

  process(block) {
    if (this.step === 1) return block;
    const out = [];
    for (let i = 0; i < block.length; i++) {
      this.sum += block[i];
      this.count += 1;
      this.position += 1;
      if (this.position >= this.step) {
        out.push(this.sum / this.count); // averaging also removes the highest frequencies
        this.position -= this.step;
        this.sum = 0;
        this.count = 0;
      }
    }
    return Float32Array.from(out);
  }
}

/**
 * Cuts the microphone stream into spoken utterances by loudness.
 * Feed it 16 kHz audio with push(); it returns a finished utterance when the
 * speaker pauses. These settings are starting values to tune in your room.
 */
export class UtteranceDetector {
  constructor({
    sampleRate = SAMPLE_RATE,
    frameMs = 20,
    startFrames = 5, // 100 ms of sound starts an utterance
    endFrames = 35, // 700 ms of silence ends it
    minSeconds = 0.6,
    maxSeconds = 6,
    preRollMs = 300,
    minThreshold = 0.012,
  } = {}) {
    this.sampleRate = sampleRate;
    this.frameSize = Math.round((sampleRate * frameMs) / 1000);
    this.startFrames = startFrames;
    this.endFrames = endFrames;
    this.minSamples = minSeconds * sampleRate;
    this.maxSamples = maxSeconds * sampleRate;
    this.preRollFrames = Math.round(preRollMs / frameMs);
    this.minThreshold = minThreshold;
    this.pending = new Float32Array(0);
    this.preRoll = [];
    this.chunks = [];
    this.length = 0;
    this.voicedSamples = 0;
    this.loudRun = 0;
    this.quietRun = 0;
    this.noise = 0.004;
    this.speaking = false;
    this.levelDb = -60;
  }

  /** Returns a list of finished utterances (usually empty). */
  push(block) {
    const joined = new Float32Array(this.pending.length + block.length);
    joined.set(this.pending);
    joined.set(block, this.pending.length);
    const finished = [];
    let offset = 0;
    while (offset + this.frameSize <= joined.length) {
      const frame = joined.subarray(offset, offset + this.frameSize);
      offset += this.frameSize;
      const done = this.frame(frame);
      if (done) finished.push(done);
    }
    this.pending = joined.slice(offset);
    return finished;
  }

  frame(frame) {
    let energy = 0;
    for (let i = 0; i < frame.length; i++) energy += frame[i] * frame[i];
    const rms = Math.sqrt(energy / frame.length);
    this.levelDb = Math.max(-60, 20 * Math.log10(rms + 1e-9));
    const loud = rms > Math.max(this.minThreshold, this.noise * 3);

    if (!this.speaking) {
      if (!loud) this.noise = 0.95 * this.noise + 0.05 * rms; // follow the room noise
      this.preRoll.push(frame.slice());
      if (this.preRoll.length > this.preRollFrames + this.startFrames)
        this.preRoll.shift();
      this.loudRun = loud ? this.loudRun + 1 : 0;
      if (this.loudRun >= this.startFrames) {
        this.speaking = true;
        this.chunks = this.preRoll;
        this.length = this.chunks.length * this.frameSize;
        this.voicedSamples = this.startFrames * this.frameSize;
        this.preRoll = [];
        this.quietRun = 0;
        this.loudRun = 0;
      }
      return null;
    }

    this.chunks.push(frame.slice());
    this.length += frame.length;
    if (loud) this.voicedSamples += frame.length;
    this.quietRun = loud ? 0 : this.quietRun + 1;
    const ended = this.quietRun >= this.endFrames;
    const tooLong = this.length >= this.maxSamples;
    if (!ended && !tooLong) return null;

    const out = new Float32Array(this.length);
    let position = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, position);
      position += chunk.length;
    }
    const voiced = this.voicedSamples;
    this.chunks = [];
    this.length = 0;
    this.voicedSamples = 0;
    this.quietRun = 0;
    this.speaking = tooLong && !ended; // a long sentence continues as the next utterance
    return voiced >= this.minSamples ? out : null;
  }
}
