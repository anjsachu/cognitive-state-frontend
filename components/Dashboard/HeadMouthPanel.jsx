"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  YAxis,
} from "recharts";

export default function HeadMouthPanel({ data, active }) {
  const metrics = [
    ["Head pitch", data.headPitch, "°"],
    ["Head yaw", data.headYaw, "°"],
    ["Head roll", data.headRoll, "°"],
    ["Yawn count", data.yawnCount, ""],
    ["Nod count", data.nodCount, ""],
  ];
  return (
    <section className="neura-panel min-w-0 p-4">
      <span className="mono-label">02 · Head and mouth</span>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {metrics.map(([label, value, unit]) => (
          <div key={label} className="border-b border-[var(--line)] pb-2">
            <span className="mono-label block">{label}</span>
            <strong className="mt-1 block font-[var(--mono)] text-lg font-light">
              {active ? value : "—"}
              {active && (
                <small className="ml-1 text-[9px] text-[var(--accent)]">
                  {unit}
                </small>
              )}
            </strong>
          </div>
        ))}
      </div>
      <div className="mt-4 border-t border-[var(--line)] pt-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="mono-label">Head pose</span>
          <div className="flex gap-2 font-[var(--mono)] text-[6px] uppercase text-[var(--faint)]">
            <span className="text-[var(--accent)]">Pitch</span>
            <span className="text-[var(--amber)]">Yaw</span>
            <span className="text-[var(--cyan)]">Roll</span>
          </div>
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
                <YAxis hide domain={[-16, 16]} />
                <Line
                  type="monotone"
                  dataKey="headPitch"
                  stroke="#b6f082"
                  strokeWidth={1.2}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="headYaw"
                  stroke="#e5bc73"
                  strokeWidth={1.2}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="headRoll"
                  stroke="#9de8dc"
                  strokeWidth={1.2}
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
