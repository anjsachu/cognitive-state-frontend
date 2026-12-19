"use client";

// components/study/MediaControls.js
// Camera and microphone switches in the top bar. Records only WHEN each one is on or off
// (a "modality" event with camera: true/false and mic: true/false), never any picture or sound.
// The text-only models use this to know which other signals were available at each moment.
// A switch only works if the learner agreed to it on the start form.
//
// The camera and voice models use the same streams: every change is announced as a browser
// event "studylog:media" with detail { camera: MediaStream | null, mic: MediaStream | null }, which
// NeuraConnection.js passes on to the NEURA backend. Their predictions come back through
// ModelStates.js; only the predictions are recorded.
//
// The label of each modality event says what happened:
//   start, camera_on, camera_off, camera_lost (unplugged or permission taken away),
//   camera_denied (browser blocked it), camera_unavailable (no camera), session_end
//   and the same with mic_…

import { useCallback, useEffect, useRef, useState } from "react";
import { useLogger } from "./LoggerProvider.js";
import { Icon, cx } from "./ui.js";

const NAMES = { camera: "camera", mic: "microphone" };
const LABELS = { camera: "Camera", mic: "Microphone" };
const ICONS = { camera: "camera", mic: "mic" };
// The camera as the dashboard asks for it (the face models were used with this picture size)
const ASK = {
  camera: {
    video: {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      facingMode: "user",
    },
  },
  mic: {
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  },
};
export const MEDIA_EVENT = "studylog:media";

export default function MediaControls() {
  const { session, log, registerBeforeEnd } = useLogger();
  const streams = useRef({ camera: null, mic: null });
  const stateRef = useRef({ camera: false, mic: false });
  const alive = useRef(false);
  const videoRef = useRef(null);
  const [on, setOn] = useState({ camera: false, mic: false });
  const [busy, setBusy] = useState(null); // "camera" or "mic" while the browser is asking
  const [message, setMessage] = useState(null);

  const allowed = {
    camera: session?.consent?.camera === true,
    mic: session?.consent?.mic === true,
  };

  const logState = useCallback(
    (label) =>
      log("modality", {
        target: "page",
        camera: stateRef.current.camera,
        mic: stateRef.current.mic,
        label,
      }),
    [log],
  );

  // Tells the camera and voice models which streams are running now
  const announce = useCallback(() => {
    window.dispatchEvent(
      new CustomEvent(MEDIA_EVENT, {
        detail: { camera: streams.current.camera, mic: streams.current.mic },
      }),
    );
  }, []);

  const setState = useCallback(
    (kind, value, label) => {
      stateRef.current = { ...stateRef.current, [kind]: value };
      setOn(stateRef.current);
      logState(label);
      announce();
    },
    [logState, announce],
  );

  // Stops one stream. Returns true if it was running.
  const stopStream = useCallback((kind) => {
    const stream = streams.current[kind];
    if (!stream) return false;
    streams.current[kind] = null;
    for (const track of stream.getTracks()) {
      track.onended = null;
      track.stop();
    }
    return true;
  }, []);

  // At the start of every session (and after a reload) both are off
  useEffect(() => {
    if (!session) return;
    alive.current = true;
    stateRef.current = { camera: false, mic: false };
    setOn(stateRef.current);
    logState("start");

    const unregisterEnd = registerBeforeEnd(() => {
      const cameraWasOn = stopStream("camera");
      const micWasOn = stopStream("mic");
      stateRef.current = { camera: false, mic: false };
      if (cameraWasOn || micWasOn) {
        logState("session_end");
        announce();
      }
    });

    return () => {
      alive.current = false;
      unregisterEnd();
      const cameraWasOn = stopStream("camera");
      const micWasOn = stopStream("mic");
      if (cameraWasOn || micWasOn) announce();
    };
  }, [session, logState, registerBeforeEnd, stopStream, announce]);

  // Show the camera picture (only on this screen)
  useEffect(() => {
    if (videoRef.current)
      videoRef.current.srcObject = on.camera ? streams.current.camera : null;
  }, [on.camera]);

  async function turnOn(kind) {
    setMessage(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      logState(`${kind}_unavailable`);
      setMessage(`This browser can't use the ${NAMES[kind]} here.`);
      return;
    }
    setBusy(kind);
    try {
      const stream = await navigator.mediaDevices.getUserMedia(ASK[kind]);
      if (!alive.current) {
        // the session ended while the browser was asking
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streams.current[kind] = stream;
      for (const track of stream.getTracks()) {
        track.onended = () => {
          if (streams.current[kind] !== stream) return;
          stopStream(kind);
          setState(kind, false, `${kind}_lost`);
          setMessage(`The ${NAMES[kind]} stopped (unplugged or blocked).`);
        };
      }
      setState(kind, true, `${kind}_on`);
    } catch (err) {
      const denied =
        err?.name === "NotAllowedError" || err?.name === "SecurityError";
      logState(denied ? `${kind}_denied` : `${kind}_unavailable`);
      setMessage(
        denied
          ? `The browser blocked the ${NAMES[kind]}. Allow it next to the address bar, then try again.`
          : `No ${NAMES[kind]} could be started (${err?.name ?? "error"}).`,
      );
    } finally {
      setBusy(null);
    }
  }

  function turnOff(kind) {
    setMessage(null);
    if (stopStream(kind)) setState(kind, false, `${kind}_off`);
  }

  if (!session) return null;

  return (
    <>
      {["camera", "mic"].map((kind) => (
        <button
          key={kind}
          type="button"
          className={cx("pill", on[kind] && "on")}
          aria-pressed={on[kind]}
          aria-label={`${on[kind] ? "Turn off" : "Turn on"} ${NAMES[kind]}`}
          title={
            allowed[kind]
              ? "No picture or sound is saved. Only on and off, and the models' estimates (e.g. alert or drowsy), are recorded."
              : `You did not agree to ${NAMES[kind]} use at the start, so it stays off.`
          }
          disabled={!allowed[kind] || busy !== null}
          onClick={() => (on[kind] ? turnOff(kind) : turnOn(kind))}
        >
          <Icon name={ICONS[kind]} size={16} />
          {busy === kind ? "Starting…" : LABELS[kind]}{" "}
          <span>{on[kind] ? "On" : "Off"}</span>
        </button>
      ))}
      {message && (
        <span role="alert" className="mediaNote">
          {message}
        </span>
      )}
      {on.camera && (
        <div className="cameraPreview">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            aria-label="Your camera (only shown here, not recorded)"
          />
          <div>
            <span className="liveDot" /> Camera on
          </div>
        </div>
      )}
    </>
  );
}
