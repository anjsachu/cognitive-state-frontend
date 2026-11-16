import FaceOverlay from "./FaceOverlay";

const LEVEL_BARS = 34;

export default function CameraPanel({
  data,
  sessionState,
  countdown,
  onCalibrate,
  videoRef,
  frameRef,
  connectionsRef,
  overlays,
  trackingStatus,
  trackingError,
  faceDetected,
  onRetry,
  levels = [],
  micReady = false,
}) {
  const recording = sessionState === "recording";
  const cameraLive = trackingStatus === "running";
  return (
    <div className="flex min-w-0 flex-col gap-2 p-4">
      <section className="relative min-h-[430px] flex-1 overflow-hidden border border-[var(--line-strong)] bg-[radial-gradient(ellipse_at_center_38%,#26302b_0,#161d19_36%,#0f1512_72%)]">
        {/* Placeholder silhouette, shown until the camera is running */}
        {!cameraLive && (
          <div className="absolute inset-x-[32%] bottom-0 h-[82%] opacity-40 blur-md">
            <div className="absolute left-[24%] top-[5%] h-[38%] w-[52%] rounded-[48%] bg-[#53605a]" />
            <div className="absolute inset-x-0 bottom-[-12%] h-[58%] rounded-[48%] bg-[#323c37]" />
          </div>
        )}
        {/* Live camera, mirrored like a mirror. Always mounted so the tracking hook can attach to it. */}
        <video
          ref={videoRef}
          muted
          playsInline
          className={`absolute inset-0 size-full -scale-x-100 object-cover transition-opacity duration-300 ${cameraLive ? "opacity-100" : "opacity-0"}`}
        />
        {cameraLive && (
          <FaceOverlay
            frameRef={frameRef}
            connectionsRef={connectionsRef}
            layers={overlays}
          />
        )}
        {[
          "left-3 top-3 border-l border-t",
          "right-3 top-3 border-r border-t",
          "bottom-3 left-3 border-b border-l",
          "bottom-3 right-3 border-b border-r",
        ].map((classes) => (
          <i
            key={classes}
            className={`absolute size-5 border-[var(--accent)] ${classes}`}
          />
        ))}
        <div className="absolute left-10 top-5 font-[var(--mono)] text-[7px] tracking-[.12em] text-[var(--muted)]">
          CAM 01{" "}
          <b className="ml-2 font-normal text-[var(--accent)]">FRONTAL</b>
        </div>
        <div className="absolute bottom-6 left-6">
          <span className="mono-label block">Tracking confidence</span>
          <strong className="font-[var(--mono)] text-2xl font-light">
            {recording ? data.trackingConfidence.toFixed(1) : "—"}
          </strong>
          <small className="ml-1 font-[var(--mono)] text-[var(--accent)]">
            %
          </small>
        </div>
        {recording && cameraLive && !faceDetected && (
          <div className="absolute inset-x-0 top-12 mx-auto w-max border border-[rgba(229,188,115,.4)] bg-[rgba(12,17,14,.85)] px-3 py-1.5 font-[var(--mono)] text-[9px] text-[var(--amber)]">
            NO FACE DETECTED
          </div>
        )}
        {recording && trackingStatus === "error" && (
          <div className="absolute inset-x-0 top-12 mx-auto w-[min(420px,88%)] border border-[rgba(221,112,98,.4)] bg-[rgba(12,17,14,.9)] px-3 py-2 text-center text-[10px] leading-4 text-[var(--danger)]">
            {trackingError}
          </div>
        )}
        {sessionState === "idle" && (
          <div className="absolute inset-0 m-auto h-max w-[min(390px,88%)] border border-[var(--line-strong)] bg-[rgba(12,17,14,.9)] p-7 text-center backdrop-blur-md">
            <span className="mx-auto grid size-11 place-items-center border border-[rgba(182,240,130,.3)] text-[var(--accent)]">
              ◎
            </span>
            <h1 className="mt-4 text-lg font-medium">Start calibration</h1>
            <p className="mx-auto mt-2 max-w-[320px] text-[11px] leading-5 text-[var(--muted)]">
              Look at the screen for 5 seconds so we can calibrate blink
              detection.
            </p>
            <button
              className="neura-button neura-button-primary mt-5"
              onClick={onCalibrate}
            >
              Start calibration
            </button>
          </div>
        )}
        {/* During calibration the card moves to the bottom so the face stays visible. */}
        {sessionState === "calibrating" && (
          <div className="absolute inset-x-0 bottom-6 mx-auto flex w-[min(460px,88%)] items-center gap-4 border border-[var(--line-strong)] bg-[rgba(12,17,14,.9)] px-5 py-3 backdrop-blur-md">
            {trackingStatus === "error" ? (
              <>
                <p className="m-0 flex-1 text-[11px] leading-5 text-[var(--danger)]">
                  {trackingError}
                </p>
                <button className="neura-button shrink-0" onClick={onRetry}>
                  Try again
                </button>
              </>
            ) : trackingStatus !== "running" ? (
              <p className="m-0 flex-1 text-[11px] leading-5 text-[var(--muted)]">
                Starting the camera and loading the face model. Allow camera
                access if the browser asks.
              </p>
            ) : !faceDetected ? (
              <p className="m-0 flex-1 text-[11px] leading-5 text-[var(--amber)]">
                No face detected. Sit facing the camera with your whole face in
                view.
              </p>
            ) : (
              <>
                <div className="flex-1">
                  <strong className="block text-[12px] font-medium">
                    Calibrating blink detection
                  </strong>
                  <p className="m-0 mt-1 text-[11px] leading-5 text-[var(--muted)]">
                    Look at the screen and keep your head still.
                  </p>
                </div>
                <strong className="font-[var(--mono)] text-4xl font-light text-[var(--accent)]">
                  {countdown}
                  <small className="ml-1 text-[9px] text-[var(--muted)]">
                    SEC
                  </small>
                </strong>
              </>
            )}
          </div>
        )}
      </section>
      <section className="neura-panel grid min-h-[82px] grid-cols-[145px_1fr_90px] items-center gap-3 px-4">
        <div>
          <span className="mono-label block">Vocal activity</span>
          <strong className="mt-1 block text-[10px] font-medium">
            {!recording
              ? "—"
              : !micReady
                ? "Microphone off"
                : data.speaking
                  ? "Speech detected"
                  : "No speech"}
          </strong>
        </div>
        {/* One bar per recent loudness reading, newest on the right */}
        <div className="flex h-9 items-center gap-[2px] overflow-hidden">
          {Array.from({ length: LEVEL_BARS }, (_, index) => {
            const level = recording
              ? levels[levels.length - LEVEL_BARS + index]
              : undefined;
            // -60 dB (silence) to -10 dB (loud speech) fills the bar height
            const height =
              level === undefined
                ? 0
                : Math.max(0, Math.min(1, (level + 60) / 50));
            return (
              <i
                key={index}
                className={`w-1 bg-[var(--accent)] ${height > 0.05 ? "opacity-80" : "opacity-30"}`}
                style={{ height: `${Math.max(6, height * 100)}%` }}
              />
            );
          })}
        </div>
        <div className="border-l border-[var(--line)] pl-2">
          <span className="mono-label block leading-3">Loudness</span>
          <strong className="font-[var(--mono)] text-[11px] font-normal">
            {recording && micReady ? data.loudness : "—"}
          </strong>
          {recording && micReady && (
            <small className="ml-1 font-[var(--mono)] text-[7px] text-[var(--muted)]">
              dB
            </small>
          )}
        </div>
      </section>
    </div>
  );
}
