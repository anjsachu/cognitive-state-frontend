/**
 * Shows what happened in the session, newest first.
 * items: [{ time: "02:15", kind: "marker" | "intervention", text: "..." }]
 * Interventions will appear here once the rules are built.
 */
export default function InterventionsPanel({ items = [], active }) {
  return (
    <section className="neura-panel min-h-[212px] p-4">
      <div className="flex items-center justify-between">
        <span className="mono-label">04 · Session events</span>
        <span className="mono-label">{active ? items.length : "—"}</span>
      </div>
      <div className="scrollbar-thin mt-3 max-h-[260px] overflow-y-auto">
        {active && items.length ? (
          [...items].reverse().map((item, index) => (
            <div
              key={`${item.time}-${index}`}
              className="grid grid-cols-[47px_1fr] gap-2 border-b border-[var(--line)] py-2"
            >
              <time className="font-[var(--mono)] text-[7px] text-[var(--accent)]">
                {item.time}
              </time>
              <div>
                <p className="m-0 font-[var(--mono)] text-[7px] uppercase text-[var(--muted)]">
                  {item.kind}
                </p>
                <p className="mt-1 text-[8px] leading-3 text-[#aeb8b2]">
                  {item.text}
                </p>
              </div>
            </div>
          ))
        ) : (
          <p className="py-8 text-center font-[var(--mono)] text-[8px] leading-4 text-[var(--faint)]">
            {active
              ? "No events yet. Use Mark event to add a note."
              : "No data yet"}
          </p>
        )}
      </div>
    </section>
  );
}
