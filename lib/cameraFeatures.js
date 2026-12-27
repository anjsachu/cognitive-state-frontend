import { LANDMARK_IDS } from "./backend/protocol.js";

export const FORMAT = "camera-frames-1";
export const SCALE = 10000;
export const FRAME_MS = 100;
export const CHUNK_MS = 20000;
export const MAX_FRAMES = 400;
export const MAX_JSON_BYTES = 400000;
const N_POINTS = LANDMARK_IDS.length * 2;
const N_MATRIX = 16;
const N_SCORES = 52;
const UNKNOWN = 2;
const DAY_MS = 24 * 3600 * 1000;

const RANGES = {
  pts: [-2, 3],
  matrix: [-10000, 10000],
  bs: [-0.01, 1.01],
};

const flag = (value) => (value === true ? 1 : value === false ? 0 : UNKNOWN);
const unflag = (n) => (n === 1 ? true : n === 0 ? false : null);

function changes(list) {
  let before = 0;
  return list.map((value) => {
    const change = value - before;
    before = value;
    return change;
  });
}

function sums(list) {
  let total = 0;
  return list.map((change) => (total += change));
}

const usable = (frame) =>
  frame.face === true &&
  Array.isArray(frame.pts) &&
  frame.pts.length * 2 === N_POINTS &&
  Array.isArray(frame.matrix) &&
  frame.matrix.length === N_MATRIX &&
  Array.isArray(frame.bs) &&
  frame.bs.length === N_SCORES;

/**
 * Packs frames into one chunk.
 * @param frames  [{ t (ms), w, h, face, gaze, closed, pts: [[x, y] * 20], matrix: [16], bs: [52] }]
 *                in time order: the "frame" messages of lib/backend/protocol.js, with t in ms
 * @param sessionId, bsNames  the 52 blendshape names in the order of bs
 */
export function packChunk(frames, { sessionId, bsNames }) {
  const faces = frames.filter(usable);
  const whole = (value) => Math.round(value * SCALE);
  const column = (get) => changes(faces.map((f) => whole(get(f))));
  return {
    format: FORMAT,
    sessionId,
    fromT: Math.round(frames[0].t),
    toT: Math.round(frames[frames.length - 1].t),
    n: frames.length,
    scale: SCALE,
    landmarkIds: LANDMARK_IDS,
    bsNames,
    t: changes(frames.map((f) => Math.round(f.t))),
    w: changes(frames.map((f) => Math.round(f.w ?? 0))),
    h: changes(frames.map((f) => Math.round(f.h ?? 0))),
    face: frames.map((f) => (usable(f) ? 1 : 0)),
    gaze: faces.map((f) => flag(f.gaze)),
    closed: faces.map((f) => flag(f.closed)),
    pts: Array.from({ length: N_POINTS }, (_, i) =>
      column((f) => f.pts[i >> 1][i & 1]),
    ),
    matrix: Array.from({ length: N_MATRIX }, (_, i) =>
      column((f) => f.matrix[i]),
    ),
    bs: Array.from({ length: N_SCORES }, (_, i) => column((f) => f.bs[i])),
  };
}

const isWholeList = (list, length) =>
  Array.isArray(list) &&
  list.length === length &&
  list.every((v) => Number.isSafeInteger(v));

/**
 * Checks a packed chunk and unpacks it.
 * @returns { errors: [...], chunk: { sessionId, fromT, toT, n, faceFrames }, frames }
 *   frames as given to packChunk (numbers rounded to 4 decimals), only when there are no errors
 */
export function unpackChunk(packed) {
  const errors = [];
  const fail = (text) => {
    errors.push(text);
    return { errors };
  };
  if (!packed || typeof packed !== "object" || Array.isArray(packed))
    return fail("the chunk must be a JSON object");
  if (packed.format !== FORMAT) return fail(`format must be ${FORMAT}`);
  if (
    typeof packed.sessionId !== "string" ||
    !/^[0-9a-f-]{36}$/.test(packed.sessionId)
  )
    return fail("sessionId looks wrong");
  const n = packed.n;
  if (!Number.isInteger(n) || n < 1 || n > MAX_FRAMES)
    return fail(`n must be 1 to ${MAX_FRAMES} frames`);
  if (packed.scale !== SCALE) return fail(`scale must be ${SCALE}`);
  if (
    !Array.isArray(packed.landmarkIds) ||
    packed.landmarkIds.length !== LANDMARK_IDS.length ||
    packed.landmarkIds.some((id, i) => id !== LANDMARK_IDS[i])
  )
    return fail("landmarkIds must be the 20 points of lib/backend/protocol.js");
  if (
    !Array.isArray(packed.bsNames) ||
    packed.bsNames.length !== N_SCORES ||
    packed.bsNames.some(
      (name) => typeof name !== "string" || !/^[A-Za-z_]{1,40}$/.test(name),
    )
  )
    return fail("bsNames must be the 52 blendshape names");

  for (const key of ["t", "w", "h"])
    if (!isWholeList(packed[key], n))
      return fail(`${key} must be ${n} whole numbers`);
  if (
    !Array.isArray(packed.face) ||
    packed.face.length !== n ||
    packed.face.some((v) => v !== 0 && v !== 1)
  )
    return fail(`face must be ${n} numbers, each 0 or 1`);
  const faceFrames = packed.face.filter((v) => v === 1).length;
  for (const key of ["gaze", "closed"]) {
    const list = packed[key];
    if (
      !Array.isArray(list) ||
      list.length !== faceFrames ||
      list.some((v) => v !== 0 && v !== 1 && v !== UNKNOWN)
    )
      return fail(`${key} must be ${faceFrames} numbers, each 0, 1 or 2`);
  }

  const t = sums(packed.t);
  if (t[0] < 0 || t[n - 1] > DAY_MS || t.some((v, i) => i > 0 && v <= t[i - 1]))
    return fail("t must go up, within one day");
  if (packed.fromT !== t[0] || packed.toT !== t[n - 1])
    return fail("fromT and toT must be the first and last t");
  const w = sums(packed.w);
  const h = sums(packed.h);
  if ([...w, ...h].some((v) => v < 0 || v > 10000))
    return fail("w and h must be 0 to 10000 pixels");

  const columns = {};
  for (const [key, count] of [
    ["pts", N_POINTS],
    ["matrix", N_MATRIX],
    ["bs", N_SCORES],
  ]) {
    const lists = packed[key];
    if (!Array.isArray(lists) || lists.length !== count)
      return fail(`${key} must have ${count} lists`);
    const [low, high] = RANGES[key].map((v) => v * SCALE);
    columns[key] = [];
    for (const list of lists) {
      if (!isWholeList(list, faceFrames))
        return fail(`each ${key} list must have ${faceFrames} whole numbers`);
      const values = sums(list);
      if (values.some((v) => v < low || v > high))
        return fail(`${key} numbers out of range`);
      columns[key].push(values);
    }
  }

  const frames = [];
  let k = 0;
  for (let i = 0; i < n; i++) {
    const frame = { t: t[i], w: w[i], h: h[i], face: packed.face[i] === 1 };
    if (frame.face) {
      const at = (list) => list[k] / SCALE;
      frame.gaze = unflag(packed.gaze[k]);
      frame.closed = unflag(packed.closed[k]);
      frame.pts = Array.from({ length: N_POINTS / 2 }, (_, p) => [
        at(columns.pts[2 * p]),
        at(columns.pts[2 * p + 1]),
      ]);
      frame.matrix = columns.matrix.map(at);
      frame.bs = columns.bs.map(at);
      k += 1;
    }
    frames.push(frame);
  }
  return {
    errors,
    chunk: {
      sessionId: packed.sessionId,
      fromT: t[0],
      toT: t[n - 1],
      n,
      faceFrames,
    },
    frames,
  };
}
