const overlays = [
  ["Face mesh", "Full landmark topology"],
  ["Eye contours", "Upper and lower lids"],
  ["Iris and gaze direction", "Estimated gaze direction"],
  ["Head pose axes", "Pitch, yaw and roll"],
  ["Mouth outline", "Lip aperture tracking"],
  ["Facial movement scores", "52 movement scores"],
  ["Bounding box and labels", "Detection metadata"],
];

export default function OverlayLayersPanel({ active, onToggle }) {
  return (
    <section>
      <div className="mb-2 flex justify-between">
        <span className="mono-label">Overlay layers</span>
        <span className="mono-label">07</span>
      </div>
      <div>
        {overlays.map(([label, subtitle], index) => (
          <button
            key={label}
            className="flex w-full items-center justify-between border-b border-[var(--line)] py-2.5 text-left"
            onClick={() => onToggle(index)}
            aria-pressed={active[index]}
          >
            <span>
              <strong
                className={`block text-[10px] font-medium ${active[index] ? "text-[var(--ink)]" : "text-[var(--muted)]"}`}
              >
                {label}
              </strong>
              <small className="mt-0.5 block text-[8px] text-[var(--faint)]">
                {subtitle}
              </small>
            </span>
            <span
              className={`h-[13px] w-[25px] rounded-full border p-[2px] transition ${
                active[index]
                  ? "border-[rgba(182,240,130,.45)] bg-[var(--accent-muted)]"
                  : "border-[#3b4540]"
              }`}
            >
              <i
                className={`block size-[7px] rounded-full transition ${
                  active[index]
                    ? "translate-x-[10px] bg-[var(--accent)]"
                    : "bg-[#59635e]"
                }`}
              />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
