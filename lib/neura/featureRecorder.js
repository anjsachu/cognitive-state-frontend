import { buildFrameMessage } from "../backend/protocol.js";
import { BLENDSHAPE_NAMES } from "./predictions.js";
import { CHUNK_MS, FRAME_MS, packChunk } from "../cameraFeatures.js";

const ENDPOINT = "/api/camera-features";
const TICK_MS = 20;
const MAX_QUEUE = 15;
const KEEPALIVE_BYTES = 60000;
const STOP = [403, 404, 409];

const namesOf = (frame) => {
  const names = frame ? Object.keys(frame.blendshapes ?? {}) : [];
  return names.length === 52 ? names : BLENDSHAPE_NAMES;
};

async function gzip(text) {
  if (typeof CompressionStream === "undefined") return null;
  const stream = new Blob([text])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

export class FeatureRecorder {
  constructor({
    sessionId,
    sessionT,
    getFrame,
    onStatus = () => {},
    onMarker = () => {},
    fetchImpl = (...args) => globalThis.fetch(...args),
    now = () => performance.now(),
    chunkMs = CHUNK_MS,
  }) {
    Object.assign(this, {
      sessionId,
      sessionT,
      getFrame,
      onStatus,
      onMarker,
      fetchImpl,
      now,
      chunkMs,
    });
    this.frames = [];
    this.queue = [];
    this.names = BLENDSHAPE_NAMES;
    this.sending = false;
    this.running = false;
    this.state = {
      recording: false,
      saved: 0,
      waiting: 0,
      dropped: 0,
      refused: false,
    };
    this.onPageHide = () => this.sendNow();
  }

  setState(changes) {
    this.state = { ...this.state, ...changes };
    this.onStatus(this.state);
  }

  start() {
    if (this.running || this.state.refused) return;
    this.running = true;
    this.next = null;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    globalThis.addEventListener?.("pagehide", this.onPageHide);
    this.setState({ recording: true });
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    clearInterval(this.timer);
    globalThis.removeEventListener?.("pagehide", this.onPageHide);
    this.flush();
    this.setState({ recording: false });
  }

  tick() {
    const t = Math.round(this.sessionT());
    if (this.next !== null && t < this.next) return;
    this.next =
      this.next === null ? t + FRAME_MS : Math.max(this.next + FRAME_MS, t);
    if (this.frames.length && t <= this.frames[this.frames.length - 1].t)
      return;
    if (
      this.frames.length &&
      t - this.frames[0].t >= this.chunkMs - FRAME_MS / 2
    )
      this.flush();
    const frame = this.getFrame();
    const message = buildFrameMessage(frame, t, 300, this.now());
    if (message.face) {
      message.gaze = frame.gazeOnScreen;
      message.closed = frame.eyesClosed;
      this.names = namesOf(frame);
    }
    this.frames.push(message);
  }

  flush() {
    if (this.frames.length === 0) return;
    const frames = this.frames;
    this.frames = [];
    this.queue.push(
      packChunk(frames, { sessionId: this.sessionId, bsNames: this.names }),
    );
    if (this.queue.length > MAX_QUEUE) {
      this.queue.splice(0, this.queue.length - MAX_QUEUE);
      if (this.state.dropped === 0) this.onMarker("camera_features_dropped");
      this.setState({ dropped: this.state.dropped + 1 });
    }
    this.setState({ waiting: this.queue.length });
    this.send();
  }

  async send() {
    if (this.sending || this.state.refused) return;
    this.sending = true;
    try {
      while (this.queue.length) {
        const chunk = this.queue[0];
        const text = JSON.stringify(chunk);
        let status;
        try {
          const body = await gzip(text);
          const res = await this.fetchImpl(ENDPOINT, {
            method: "POST",
            headers: {
              "Content-Type": body ? "application/gzip" : "application/json",
            },
            body: body ?? text,
          });
          status = res.status;
        } catch {
          break; // offline for a moment: again with the next chunk
        }
        if (status >= 200 && status < 300) {
          this.queue.shift();
          this.setState({
            saved: this.state.saved + 1,
            waiting: this.queue.length,
          });
        } else if (STOP.includes(status)) {
          this.queue = [];
          this.onMarker("camera_features_refused");
          this.setState({ refused: true, waiting: 0 });
          this.running = false;
          clearInterval(this.timer);
          globalThis.removeEventListener?.("pagehide", this.onPageHide);
          this.setState({ recording: false });
        } else if (status === 400 || status === 413) {
          this.queue.shift();
          this.setState({
            dropped: this.state.dropped + 1,
            waiting: this.queue.length,
          });
        } else break;
      }
    } finally {
      this.sending = false;
    }
  }

  sendNow() {
    let frames = this.frames;
    this.frames = [];
    while (frames.length) {
      const text = JSON.stringify(
        packChunk(frames, { sessionId: this.sessionId, bsNames: this.names }),
      );
      if (text.length <= KEEPALIVE_BYTES) {
        try {
          this.fetchImpl(ENDPOINT, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: text,
            keepalive: true,
          }).catch(() => {});
        } catch {}
        return;
      }
      frames = frames.slice(Math.ceil(frames.length / 4));
    }
  }
}
