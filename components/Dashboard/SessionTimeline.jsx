"use client";

import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { timelineEvents } from "@/lib/mock-data";

export default function SessionTimeline({ data }) {
  const [range, setRange] = useState("Full session");
  const [zoom, setZoom] = useState(100);
  const visible = useMemo(() => {
    const rangeCount =
      range === "Last minute"
        ? 60
        : range === "Last 5 minutes"
          ? 300
          : data.length;
    const ranged = data.slice(-rangeCount);
    const count = Math.max(30, Math.round(ranged.length * (zoom / 100)));
    return ranged.slice(-count);
  }, [data, range, zoom]);

  return (
    <div className="space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="mono-label block">Session overview</span>
          <strong className="mt-1 block text-sm font-medium">
            Multimodal state timeline
          </strong>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex h-[34px] items-center gap-2 border border-[var(--line)] px-3">
            <span className="mono-label">Range</span>
            <select
              value={range}
              onChange={(event) => setRange(event.target.value)}
              className="bg-[var(--surface)] font-[var(--mono)] text-[8px] outline-none"
            >
              <option>Full session</option>
              <option>Last 5 minutes</option>
              <option>Last minute</option>
            </select>
          </label>
          <label className="flex h-[34px] items-center gap-2 border border-[var(--line)] px-3">
            <span className="mono-label">Zoom</span>
            <input
              aria-label="Timeline zoom"
              type="range"
              min="20"
              max="100"
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
              className="w-24 accent-[var(--accent)]"
            />
          </label>
          <button
            className="neura-button"
            onClick={() => downloadFile("neura-session.csv", toCsv(data))}
          >
            Download CSV
          </button>
          <button
            className="neura-button"
            onClick={() =>
              downloadFile(
                "neura-session-report.txt",
                "NEURA session report\nParticipant P-0241\nSession duration 06:00",
              )
            }
          >
            Download session report
          </button>
        </div>
      </div>
      <section className="neura-panel h-[390px] p-4">
        {visible.length ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={visible}
              margin={{ top: 10, right: 12, left: -22, bottom: 4 }}
            >
              <CartesianGrid stroke="rgba(196,218,207,.08)" vertical={false} />
              <XAxis
                dataKey="time"
                stroke="#56615b"
                tick={{ fill: "#68736d", fontSize: 8 }}
                minTickGap={44}
              />
              <YAxis
                domain={[0, 100]}
                stroke="#56615b"
                tick={{ fill: "#68736d", fontSize: 8 }}
              />
              <Tooltip
                contentStyle={{
                  background: "#111714",
                  border: "1px solid rgba(196,218,207,.2)",
                  fontSize: 10,
                }}
                labelStyle={{ color: "#b6f082" }}
              />
              <Line
                type="monotone"
                dataKey="focus"
                name="Focus"
                stroke="#b6f082"
                dot={false}
                strokeWidth={1.6}
              />
              <Line
                type="monotone"
                dataKey="drowsiness"
                name="Drowsiness"
                stroke="#e5bc73"
                dot={false}
                strokeWidth={1.4}
              />
              <Line
                type="monotone"
                dataKey="frustration"
                name="Frustration"
                stroke="#9de8dc"
                dot={false}
                strokeWidth={1.4}
              />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <p className="grid h-full place-items-center font-[var(--mono)] text-[8px] text-[var(--faint)]">
            No data yet
          </p>
        )}
      </section>
      <section className="neura-panel overflow-hidden">
        <Lane label="Blinks">
          {timelineEvents.blinks.map((second) => (
            <Tick key={second} second={second} color="var(--accent)" />
          ))}
        </Lane>
        <Lane label="Speech">
          {timelineEvents.speech.map((event) => (
            <Block
              key={event.start}
              start={event.start}
              end={event.end}
              color="rgba(157,232,220,.48)"
              title={`Speech ${event.start}s–${event.end}s`}
            />
          ))}
        </Lane>
        <Lane label="Emotion">
          {timelineEvents.emotions.map((event) => (
            <Block
              key={event.start}
              start={event.start}
              end={event.end}
              color={
                event.label === "neutral"
                  ? "rgba(182,240,130,.25)"
                  : event.label === "confused"
                    ? "rgba(229,188,115,.45)"
                    : "rgba(221,112,98,.42)"
              }
              title={event.label}
            />
          ))}
        </Lane>
        <Lane label="Interventions">
          {timelineEvents.interventions.map((event) => (
            <Flag
              key={event.second}
              second={event.second}
              note={event.note}
              color="var(--amber)"
            />
          ))}
        </Lane>
        <Lane label="Research events">
          {timelineEvents.markers.map((event) => (
            <Flag
              key={event.second}
              second={event.second}
              note={event.note}
              color="var(--cyan)"
            />
          ))}
        </Lane>
      </section>
    </div>
  );
}

function Lane({ label, children }) {
  return (
    <div className="grid min-h-11 grid-cols-[130px_1fr] border-b border-[var(--line)] last:border-0">
      <span className="mono-label flex items-center border-r border-[var(--line)] px-4">
        {label}
      </span>
      <div className="relative mx-3 my-2">{children}</div>
    </div>
  );
}

function Tick({ second, color }) {
  return (
    <i
      title={`Blink at ${second}s`}
      className="absolute bottom-0 top-0 w-px"
      style={{ left: `${(second / 360) * 100}%`, background: color }}
    />
  );
}
function Block({ start, end, color, title }) {
  return (
    <i
      title={title}
      className="absolute bottom-0 top-0"
      style={{
        left: `${(start / 360) * 100}%`,
        width: `${((end - start) / 360) * 100}%`,
        background: color,
      }}
    />
  );
}
function Flag({ second, note, color }) {
  return (
    <i
      title={`${second}s · ${note}`}
      className="absolute bottom-0 top-0 w-px after:absolute after:left-0 after:top-0 after:h-2 after:w-2 after:[clip-path:polygon(0_0,100%_25%,0_100%)] after:bg-[var(--flag)]"
      style={{
        left: `${(second / 360) * 100}%`,
        background: color,
        "--flag": color,
      }}
    />
  );
}

function toCsv(data) {
  return [
    "time,focus,drowsiness,frustration",
    ...data.map((p) => `${p.time},${p.focus},${p.drowsiness},${p.frustration}`),
  ].join("\n");
}
function downloadFile(filename, content) {
  const anchor = document.createElement("a");
  anchor.href = URL.createObjectURL(
    new Blob([content], { type: "text/plain" }),
  );
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(anchor.href);
}
