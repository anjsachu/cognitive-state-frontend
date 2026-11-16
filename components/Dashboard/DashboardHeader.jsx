const formatTime = (seconds) =>
  [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");

export default function DashboardHeader({
  sessionState,
  elapsed,
  participantId,
  onParticipantChange,
  onToggleSession,
  onMarkEvent,
  onExport,
}) {
  const recording = sessionState === "recording";
  const status =
    sessionState === "idle"
      ? "READY TO CALIBRATE"
      : sessionState === "calibrating"
        ? "CALIBRATING"
        : "RECORDING";
  return (
    <header className="flex min-h-[70px] w-full flex-wrap items-center gap-2 border-b border-[var(--line)] px-4 py-3">
      <div className="mr-auto flex min-w-[200px] items-center gap-3">
        <span className="grid size-9 place-items-center border border-[rgba(182,240,130,.3)] text-[var(--accent)]">
          ∿
        </span>
        <div className="leading-none">
          <strong className="text-[15px] tracking-[.22em]">NEURA</strong>
          <small className="mt-1 block font-[var(--mono)] text-[8px] tracking-[.12em] text-[var(--muted)]">
            COGNITIVE OBSERVATORY
          </small>
        </div>
      </div>
      <label className="flex h-9 items-center border border-[var(--line)] px-3">
        <span className="mono-label mr-2">Participant</span>
        <input
          aria-label="Participant ID"
          value={participantId}
          onChange={(event) => onParticipantChange(event.target.value)}
          className="w-24 bg-transparent font-[var(--mono)] text-[10px] text-[var(--ink)] outline-none"
        />
      </label>
      <div className="flex h-9 items-center gap-2 border border-[var(--line)] px-3 font-[var(--mono)] text-[9px]">
        <i
          className={`size-1.5 rounded-full ${recording ? "bg-[var(--accent)] shadow-[0_0_10px_var(--accent)]" : "bg-[var(--faint)]"}`}
        />
        <span className="text-[var(--muted)]">{status}</span>
        <strong className="ml-2 min-w-[60px] font-normal text-[var(--ink)]">
          {recording ? formatTime(elapsed) : "— — : — — : — —"}
        </strong>
      </div>
      <button
        className={`neura-button ${sessionState === "idle" ? "neura-button-primary" : "border-[rgba(221,112,98,.4)] text-[var(--danger)]"}`}
        onClick={onToggleSession}
      >
        {sessionState === "idle"
          ? "Start session"
          : sessionState === "calibrating"
            ? "Cancel calibration"
            : "Stop session"}
      </button>
      <button className="neura-button" onClick={onMarkEvent}>
        + Mark event
      </button>
      <button className="neura-button" onClick={onExport}>
        ⇩ Export data
      </button>
    </header>
  );
}
