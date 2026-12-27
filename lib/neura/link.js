import {
  FRAME_INTERVAL_S,
  TAG_AUDIO,
  TAG_FACE,
  blendNames,
  buildFrameMessage,
  tagged,
} from "../backend/protocol.js";
import { BLENDSHAPE_NAMES, predictionsFrom } from "./predictions.js";

const FACE_CROP_MS = 700; // one face picture every 0.7 s, as in the dashboard
const TICK_MS = 20;
const RETRY_MS = 10000;
const REFUSED = 1008; // the backend's close code for a wrong access key or page address

export class NeuraLink {
  constructor({
    url,
    getFrame = () => null,
    makeCrop = null,
    onStatus = () => {},
    onPredictions = () => {},
    onMarker = () => {},
    WebSocketImpl = globalThis.WebSocket,
    now = () => performance.now(),
    retryMs = RETRY_MS,
  }) {
    Object.assign(this, {
      url,
      getFrame,
      makeCrop,
      onStatus,
      onPredictions,
      onMarker,
      WebSocketImpl,
      now,
      retryMs,
    });
    this.ws = null;
    this.stopped = true;
    this.state = {
      status: "off",
      error: "",
      models: null,
      calibrating: false,
      calibrationLeftS: null,
    };
  }

  setState(changes) {
    this.state = { ...this.state, ...changes };
    this.onStatus(this.state);
  }

  start() {
    if (!this.stopped) return;
    this.stopped = false;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.connect();
  }

  stop() {
    this.stopped = true;
    clearInterval(this.timer);
    clearTimeout(this.retry);
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        ws.close();
      } catch {
        // already closed
      }
    }
    this.setState({
      status: "off",
      error: "",
      calibrating: false,
      calibrationLeftS: null,
    });
  }

  connect() {
    if (this.stopped) return;
    this.live = false;
    this.opened = false;
    this.cropsInFlight = [];
    this.calibrated = false;
    this.setState({
      status: "connecting",
      error: "",
      calibrating: false,
      calibrationLeftS: null,
    });
    let ws;
    try {
      ws = new this.WebSocketImpl(this.url);
    } catch (error) {
      return this.lost(`The backend address is not valid: ${error.message}`);
    }
    this.ws = ws;
    ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      this.opened = true;
      this.reportedUnreachable = false;
      this.setState({ status: "waiting" });
      const names = blendNames(this.getFrame()) ?? BLENDSHAPE_NAMES;
      ws.send(
        JSON.stringify({
          type: "start",
          participant: "study",
          bs_names: names,
          record: false,
          record_media: false,
        }),
      );
    };
    ws.onmessage = (event) => {
      if (typeof event.data !== "string") return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      this.receive(message);
    };
    ws.onerror = () => {
      if (this.ws !== ws || this.opened) return;
      this.ws = null;
      try {
        ws.close();
      } catch {}
      this.unreachable();
    };
    ws.onclose = (event) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (event.code === REFUSED) {
        this.onMarker("neura_refused");
        this.setState({
          status: "error",
          error: `The backend refused the connection: ${event.reason || "not allowed"}`,
        });
        return;
      }
      if (!this.opened) return this.unreachable();
      this.onMarker("neura_lost");
      this.lost("The connection to the backend was lost.");
    };
  }

  unreachable() {
    if (!this.reportedUnreachable) this.onMarker("neura_unreachable");
    this.reportedUnreachable = true;
    this.lost("The backend can't be reached.");
  }

  lost(error) {
    this.live = false;
    this.setState({
      status: "error",
      error,
      calibrating: false,
      calibrationLeftS: null,
    });
    clearTimeout(this.retry);
    if (!this.stopped)
      this.retry = setTimeout(() => this.connect(), this.retryMs);
  }

  receive(message) {
    if (message.type === "ready") {
      this.setState({ models: message.models ?? null });
    } else if (message.type === "started") {
      this.live = true;
      this.t0 = this.now();
      this.nextSample = 0;
      this.lastCrop = -Infinity;
      this.onMarker("neura_connected");
      this.setState({ status: "live", calibrating: true });
    } else if (message.type === "cognitive") {
      if (message.calibrated && !this.calibrated) {
        this.calibrated = true;
        this.onMarker("neura_calibrated");
      }
      const left = Number.isFinite(message.calibration_left_s)
        ? message.calibration_left_s
        : null;
      if (
        this.state.calibrating !== !message.calibrated ||
        this.state.calibrationLeftS !== left
      ) {
        this.setState({
          calibrating: !message.calibrated,
          calibrationLeftS: message.calibrated ? null : left,
        });
      }
    } else if (message.type === "error") {
      this.setState({
        error: String(message.message ?? "The backend reported an error."),
      });
    }
    const extra = {};
    if (message.type === "face_emotion" || message.type === "face_skipped") {
      const sentAt = this.cropsInFlight.shift();
      if (message.type === "face_emotion" && sentAt !== undefined)
        extra.latencyMs = Math.round(this.now() - sentAt);
    }
    const list = predictionsFrom(message, extra);
    if (list.length) this.onPredictions(list);
  }

  open() {
    return this.ws && this.ws.readyState === 1;
  }

  tick() {
    if (!this.live || !this.open()) return;
    const now = this.now();
    const frame = this.getFrame();
    const t = (now - this.t0) / 1000;
    if (t >= this.nextSample) {
      this.nextSample = Math.max(this.nextSample + FRAME_INTERVAL_S, t);
      const message = buildFrameMessage(
        frame,
        Math.round(t * 1000) / 1000,
        300,
        now,
      );
      if (message.face) {
        message.gaze = frame.gazeOnScreen;
        message.closed = frame.eyesClosed;
      }
      this.ws.send(JSON.stringify(message));
    }
    const fresh = frame && frame.landmarks && now - frame.t < 300;
    if (
      fresh &&
      this.makeCrop &&
      now - this.lastCrop >= FACE_CROP_MS &&
      this.cropsInFlight.length < 3 &&
      this.ws.bufferedAmount < 500_000
    ) {
      this.lastCrop = now;
      const ws = this.ws;
      Promise.resolve(this.makeCrop(frame))
        .then((jpeg) => {
          if (!jpeg || this.ws !== ws || !this.open()) return;
          this.cropsInFlight.push(this.now());
          ws.send(tagged(TAG_FACE, jpeg));
        })
        .catch(() => {});
    }
  }

  sendAudio(pcm) {
    if (!this.live || !this.open()) return false;
    this.ws.send(
      tagged(TAG_AUDIO, pcm instanceof ArrayBuffer ? pcm : pcm.buffer),
    );
    return true;
  }
}
