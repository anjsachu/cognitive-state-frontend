const layers = [
  ["◎", "Face geometry", "478-point mapping", "face"],
  ["◉", "Eye tracking", "Blink + gaze on screen", "face"],
  ["⌁", "Voice analysis", "Emotion from speech", "voice"],
];

/**
 * status: { face, voice, server } where each is "live", "off" or "standby".
 * audioLevel: current microphone loudness in dB (-60 = silence).
 */
export default function InputLayersPanel({
  data,
  active,
  status = {},
  audioLevel = -60,
}) {
  const tag = (kind) =>
    !active ? "STANDBY" : status[kind] === "live" ? "LIVE" : "OFF";
  const audioPercent = Math.round(
    Math.max(0, Math.min(1, (audioLevel + 60) / 50)) * 100,
  );
  const quality = [
    // Share of recent video frames in which the face was found
    [
      "Video",
      `${Math.round(data.trackingConfidence)}%`,
      data.trackingConfidence,
    ],
    [
      "Audio",
      status.voice === "live" ? `${audioPercent}%` : "OFF",
      status.voice === "live" ? audioPercent : 0,
    ],
    ["Lighting", `${data.lighting}%`, data.lighting],
    ["Face detected", data.faceDetected ? "YES" : "NO"],
    ["Frame rate", `${data.frameRate} fps`],
    ["Server latency", `${data.latency} ms`],
  ];
  // Overall verdict from the things that make the results unreliable
  let overall = "STANDBY";
  if (active) {
    if (status.server !== "live") overall = "SERVER OFFLINE";
    else if (!data.faceDetected) overall = "NO FACE";
    else if (data.frameRate < 15) overall = "LOW FRAME RATE";
    else if (data.lighting < 25) overall = "TOO DARK";
    else overall = "GOOD";
  }
  const good = overall === "GOOD" || overall === "STANDBY";
  return (
    <aside className="border-r border-[var(--line)] p-4">
      <div className="mb-3 flex justify-between">
        <span className="mono-label">Input layers</span>
        <span className="mono-label">03</span>
      </div>
      <div className="space-y-1">
        {layers.map(([icon, label, subtitle, kind]) => {
          const live = active && status[kind] === "live";
          return (
            <div
              key={label}
              className={`grid w-full grid-cols-[32px_1fr_auto] items-center gap-2 border px-2 py-3 text-left ${
                live
                  ? "border-[var(--line)] bg-white/[.025] shadow-[inset_2px_0_var(--accent)]"
                  : "border-transparent"
              }`}
            >
              <span className="grid size-8 place-items-center bg-[var(--surface-raised)] text-[var(--accent)]">
                {icon}
              </span>
              <span>
                <strong className="block text-[11px] font-medium">
                  {label}
                </strong>
                <small className="mt-0.5 block text-[8px] text-[var(--muted)]">
                  {subtitle}
                </small>
              </span>
              <i
                className={`font-[var(--mono)] text-[7px] not-italic ${
                  active && !live
                    ? "text-[var(--amber)]"
                    : "text-[var(--accent)]"
                }`}
              >
                {tag(kind)}
              </i>
            </div>
          );
        })}
      </div>
      <section className="mt-6 border-t border-[var(--line)] pt-4">
        <div className="mb-4 flex justify-between">
          <span className="mono-label">Signal quality</span>
          <span
            className={`font-[var(--mono)] text-[7px] ${good ? "text-[var(--accent)]" : "text-[var(--amber)]"}`}
          >
            {overall}
          </span>
        </div>
        <div className="space-y-3">
          {quality.map(([label, value, bar]) => (
            <div
              key={label}
              className={`grid items-center gap-2 font-[var(--mono)] text-[8px] ${
                bar === undefined
                  ? "grid-cols-[1fr_auto]"
                  : "grid-cols-[62px_1fr_42px]"
              }`}
            >
              <span className="text-[var(--muted)]">{label}</span>
              {bar !== undefined && (
                <span className="h-0.5 bg-[#252d29]">
                  <i
                    className="block h-full bg-[var(--accent)] transition-all"
                    style={{
                      width: active
                        ? `${Math.max(0, Math.min(100, bar))}%`
                        : "0%",
                    }}
                  />
                </span>
              )}
              <strong className="text-right font-normal text-[#aab4ae]">
                {active ? value : "—"}
              </strong>
            </div>
          ))}
        </div>
      </section>
    </aside>
  );
}
