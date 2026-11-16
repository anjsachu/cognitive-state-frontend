"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  YAxis,
} from "recharts";

export default function EyeMetricsPanel({ data, active }) {
  return (
    <section className="neura-panel min-w-0 p-4">
      <span className="mono-label">01 · Eye metrics</span>
      <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-4">
        <Metric
          label="Blinks per minute"
          value={active ? `${data.blinksPerMinute}` : "—"}
          unit={active ? "/min" : ""}
        />
        <Metric
          label="Eyes-closed time"
          value={active ? `${data.eyesClosed}` : "—"}
          unit={active ? "% of last 60 s" : ""}
        />
        <Metric
          label="Eye openness"
          value={active ? `${data.eyeOpenness}` : "—"}
          unit={active ? "%" : ""}
        />
        <Metric
          label="Gaze on screen"
          value={active ? `${data.gazeOnScreen}` : "—"}
          unit={active ? "%" : ""}
        />
      </div>
      <div className="mt-5 border-t border-[var(--line)] pt-3">
        <div className="mb-2 flex justify-between">
          <span className="mono-label">Eye openness</span>
          <span className="mono-label">Last 30 s</span>
        </div>
        <div className="h-20 w-full">
          {active ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={data.history.slice(-30)}
                margin={{ top: 3, right: 1, left: 1, bottom: 1 }}
              >
                <CartesianGrid
                  stroke="rgba(196,218,207,.06)"
                  vertical={false}
                />
                <YAxis hide domain={[0, 100]} />
                <Line
                  type="monotone"
                  dataKey="eyeOpenness"
                  stroke="#b6f082"
                  strokeWidth={1.3}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="grid h-full place-items-center font-[var(--mono)] text-[8px] text-[var(--faint)]">
              — — —
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Metric({ label, value, unit }) {
  return (
    <div className="min-w-0">
      <span className="mono-label block">{label}</span>
      <strong className="mt-1 block font-[var(--mono)] text-xl font-light">
        {value}
        {unit && (
          <small className="ml-1 text-[7px] text-[var(--muted)]">{unit}</small>
        )}
      </strong>
    </div>
  );
}
