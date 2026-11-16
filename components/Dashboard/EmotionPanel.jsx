import { emotionLabels } from "@/lib/mock-data";

/**
 * emotions: { face, voice, combined }, each a map of emotion -> percent, or null.
 * voiceWeight: how much the last spoken sentence still counts (0 to 1).
 */
export default function EmotionPanel({
  emotions,
  voiceWeight = 0,
  agree,
  note = "",
  active,
}) {
  return (
    <section className="neura-panel min-h-[300px] p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="mono-label">03 · Emotion</span>
        {active && note && (
          <span className="truncate font-[var(--mono)] text-[9px] text-[var(--amber)]">
            {note}
          </span>
        )}
        {active && !note && agree === false && (
          <span className="font-[var(--mono)] text-[9px] text-[var(--amber)]">
            Face and voice differ
          </span>
        )}
      </div>
      <div className="mt-3 space-y-4">
        {["face", "voice", "combined"].map((source) => {
          const values = active ? emotions?.[source] : null;
          const voiceIdle = source === "voice" && voiceWeight === 0;
          const muted = !values || voiceIdle;
          const top = values
            ? emotionLabels.reduce((a, b) => (values[b] > values[a] ? b : a))
            : null;
          return (
            <div key={source} className={muted ? "opacity-35" : ""}>
              <div className="mb-1.5 flex justify-between">
                <span className="font-[var(--mono)] text-[7px] uppercase tracking-wider text-[#a1aca6]">
                  {source}
                </span>
                <span className="font-[var(--mono)] text-[11px] text-[var(--faint)]">
                  {!active
                    ? ""
                    : source === "voice" && voiceIdle
                      ? values
                        ? "No recent speech"
                        : "No speech yet"
                      : !values
                        ? "No data yet"
                        : source === "voice"
                          ? `weight ${Math.round(voiceWeight * 100)}%`
                          : ""}
                </span>
              </div>
              <div
                className="space-y-0.5"
                aria-label={`${source} emotion probabilities`}
              >
                {emotionLabels.map((label) => (
                  <div
                    key={label}
                    className="grid grid-cols-[58px_1fr_30px] items-center gap-1.5"
                  >
                    <span
                      className={`truncate font-[var(--mono)] text-[11px] uppercase ${
                        label === top && !muted
                          ? "text-[var(--accent)]"
                          : "text-[var(--faint)]"
                      }`}
                    >
                      {label}
                    </span>
                    <div className="h-1 bg-[#222a26]">
                      <i
                        className="block h-full bg-[var(--accent)] opacity-70 transition-all duration-300"
                        style={{ width: values ? `${values[label]}%` : "0%" }}
                      />
                    </div>
                    <small className="text-right font-[var(--mono)] text-[11px] text-[var(--faint)]">
                      {values ? `${values[label]}%` : "—"}
                    </small>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
