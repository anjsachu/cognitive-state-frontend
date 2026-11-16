"use client";

import { Line, LineChart, ResponsiveContainer } from "recharts";
import { getStateStatus } from "@/lib/mock-data";

const statusColor = {
  Normal: "text-[var(--accent)]",
  Watch: "text-[var(--amber)]",
  Alert: "text-[var(--danger)]",
};

/** `note` replaces "Last 60 s" while the models are not ready (calibrating, no face, offline). */
export default function StateScoresPanel({ data, active, note = "" }) {
  const scores = [
    {
      label: "Focus",
      key: "focus",
      value: data.focus,
      status: getStateStatus(data.focus, true),
      color: "#b6f082",
    },
    {
      label: "Drowsiness",
      key: "drowsiness",
      value: data.drowsiness,
      status: getStateStatus(data.drowsiness),
      color: "#e5bc73",
    },
    {
      label: "Frustration / confusion",
      key: "frustration",
      value: data.frustration,
      status: getStateStatus(data.frustration),
      color: "#9de8dc",
      experimental: true,
    },
  ];
  return (
    <section className="mt-6">
      <div className="mb-1 flex justify-between gap-2 border-b border-[var(--line)] pb-2">
        <span className="mono-label">State scores</span>
        <span
          className={`mono-label truncate ${active && note ? "text-[var(--amber)]" : ""}`}
        >
          {active && note ? note : "Last 60 s"}
        </span>
      </div>
      {scores.map((score) => {
        // A score is shown only when the session runs and the model has produced a value
        const ready =
          active && score.value !== null && score.value !== undefined;
        return (
          <div key={score.label} className="border-b border-[var(--line)] py-3">
            <div className="flex items-center justify-between">
              <span className="mono-label">
                {score.label}
                {score.experimental && (
                  <i className="ml-2 border border-[var(--line)] px-1 py-0.5 text-[6px] not-italic text-[var(--faint)]">
                    experimental
                  </i>
                )}
              </span>
              <b
                className={`font-[var(--mono)] text-[8px] font-normal uppercase ${
                  ready ? statusColor[score.status] : "text-[var(--faint)]"
                }`}
              >
                {ready ? score.status : "—"}
              </b>
            </div>
            <div className="mt-1 grid grid-cols-[68px_1fr] items-end gap-2">
              <strong className="font-[var(--mono)] text-[28px] font-light">
                {ready ? score.value : "—"}
                {ready && (
                  <small className="text-[9px] text-[var(--accent)]">%</small>
                )}
              </strong>
              <div className="h-9">
                {ready ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.history.slice(-60)}>
                      <Line
                        type="monotone"
                        dataKey={score.key}
                        stroke={score.color}
                        strokeWidth={1.25}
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
          </div>
        );
      })}
    </section>
  );
}
