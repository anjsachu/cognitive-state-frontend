// app/api/camera-features/route.js
// POST /api/camera-features — one chunk of the camera-feature dataset (lib/cameraFeatures.js) from
// the study page (lib/neura/featureRecorder.js): about 20 s of face measurements, never a picture.
// The body is the packed chunk as JSON, or the same JSON compressed with gzip (Content-Type
// application/gzip). Stored compressed in the camera_features collection, one document per chunk:
//   { sessionId, participantCode, fromT, toT, frames, faceFrames, format, data (gzip), bytes, receivedAt }
// and the session counts what it has (cameraFeatureChunks, cameraFeatureFrames, cameraFeatureBytes).
//
// Refused (403) unless the participant ticked both "Use my camera" and "Also store the face
// measurements". Accepted while the session runs and up to 5 minutes after it ended (the last
// chunk can arrive a little late); later: 409. The same chunk twice (a retry) is stored once.

import { gunzipSync, gzipSync } from "node:zlib";
import { getDb, COLLECTIONS } from "../../../lib/mongodb.js";
import { MAX_JSON_BYTES, unpackChunk } from "../../../lib/cameraFeatures.js";
import { ok, fail, serverError } from "../../../lib/http.js";

const MAX_UPLOAD_BYTES = MAX_JSON_BYTES; // a compressed chunk is far smaller
const MAX_SESSION_BYTES = 40 * 1024 * 1024; // about 10 hours of camera, a safety limit
const LATE_MS = 5 * 60 * 1000;
const DUPLICATE_KEY = 11000;

export async function POST(request) {
  let raw;
  try {
    raw = Buffer.from(await request.arrayBuffer());
  } catch {
    return fail(400, "could not read the body");
  }
  if (raw.length === 0) return fail(400, "the body is empty");
  if (raw.length > MAX_UPLOAD_BYTES) return fail(413, "the chunk is too big");

  const zipped = (request.headers.get("content-type") ?? "").includes("gzip");
  let packed;
  try {
    const text = zipped
      ? gunzipSync(raw, { maxOutputLength: MAX_JSON_BYTES }).toString("utf8")
      : raw.toString("utf8");
    packed = JSON.parse(text);
  } catch {
    return fail(
      400,
      zipped ? "the body is not gzip-compressed JSON" : "the body is not JSON",
    );
  }
  const { errors, chunk } = unpackChunk(packed);
  if (errors.length) return fail(400, errors);

  try {
    const db = await getDb();
    const sessions = db.collection(COLLECTIONS.sessions);
    const session = await sessions.findOne(
      { sessionId: chunk.sessionId },
      {
        projection: {
          participantCode: 1,
          consent: 1,
          status: 1,
          endedAt: 1,
          cameraFeatureBytes: 1,
        },
      },
    );
    if (!session) return fail(404, "unknown session");
    if (
      session.consent?.camera !== true ||
      session.consent?.cameraFeatures !== true
    ) {
      return fail(403, "no consent to store camera features in this session");
    }
    if (
      session.status === "ended" &&
      !(session.endedAt && Date.now() - new Date(session.endedAt) < LATE_MS)
    ) {
      return fail(409, "the session has ended");
    }

    const data = zipped ? raw : gzipSync(raw);
    if ((session.cameraFeatureBytes ?? 0) + data.length > MAX_SESSION_BYTES) {
      return fail(
        409,
        "this session has stored as much camera data as allowed",
      );
    }

    try {
      await db.collection(COLLECTIONS.cameraFeatures).insertOne({
        sessionId: chunk.sessionId,
        participantCode: session.participantCode, // makes deleting one person's data a single command
        fromT: chunk.fromT,
        toT: chunk.toT,
        frames: chunk.n,
        faceFrames: chunk.faceFrames,
        format: packed.format,
        data,
        bytes: data.length,
        receivedAt: new Date(),
      });
    } catch (err) {
      if (err?.code === DUPLICATE_KEY)
        return ok({ stored: false, duplicate: true });
      throw err;
    }
    await sessions.updateOne(
      { sessionId: chunk.sessionId },
      {
        $inc: {
          cameraFeatureChunks: 1,
          cameraFeatureFrames: chunk.n,
          cameraFeatureBytes: data.length,
        },
      },
    );
    return ok({
      stored: true,
      frames: chunk.n,
      faceFrames: chunk.faceFrames,
      bytes: data.length,
    });
  } catch (err) {
    return serverError(err, "POST /api/camera-features");
  }
}
