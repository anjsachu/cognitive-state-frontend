"use client";

// components/study/SessionStartForm.js
// The first screen: participant code, keyboard type and consent choices.

import { useEffect, useState } from "react";
import { useLogger } from "./LoggerProvider.js";

const box = {
  display: "flex",
  gap: 8,
  alignItems: "flex-start",
  margin: "6px 0",
};

const NO_MATERIAL = "none";

export default function SessionStartForm() {
  const { begin } = useLogger();
  const [participantCode, setParticipantCode] = useState("");
  const [materials, setMaterials] = useState(null); // null = still loading
  const [materialId, setMaterialId] = useState(NO_MATERIAL);
  const [keyboardType, setKeyboardType] = useState("laptop");
  const [consent, setConsent] = useState({
    logging: false,
    storeText: false,
    camera: false,
    mic: false,
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const toggle = (key) => setConsent((c) => ({ ...c, [key]: !c[key] }));

  // The PDFs a researcher has uploaded (see /admin/materials)
  useEffect(() => {
    let cancelled = false;
    fetch("/api/materials")
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        const list = data.materials ?? [];
        setMaterials(list);
        if (list.length > 0) setMaterialId(list[0].materialId);
      })
      .catch(() => !cancelled && setMaterials([]));
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(e) {
    e.preventDefault();
    setError(null);

    const code = participantCode.trim().toUpperCase();
    if (!/^P\d{3,4}$/.test(code))
      return setError("Enter a participant code like P001.");
    if (!consent.logging)
      return setError("Consent to logging is needed to take part.");

    setBusy(true);
    try {
      await begin({ participantCode: code, materialId, consent, keyboardType });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      style={{ display: "grid", gap: 16, maxWidth: 520 }}
    >
      <h1 style={{ margin: 0, fontSize: 22 }}>Start a study session</h1>

      <label style={{ display: "grid", gap: 4 }}>
        Participant code
        <input
          value={participantCode}
          onChange={(e) => setParticipantCode(e.target.value)}
          placeholder="P001"
          autoComplete="off"
          style={{ padding: 8, fontSize: 16 }}
        />
      </label>

      <label style={{ display: "grid", gap: 4 }}>
        Material
        <select
          value={materialId}
          onChange={(e) => setMaterialId(e.target.value)}
          disabled={materials === null}
          style={{ padding: 8, fontSize: 16 }}
        >
          {materials === null && <option value={NO_MATERIAL}>Loading…</option>}
          {materials?.map((m) => (
            <option key={m.materialId} value={m.materialId}>
              {m.title} ({m.pageCount} pages)
            </option>
          ))}
          {materials !== null && (
            <option value={NO_MATERIAL}>No material (notes only)</option>
          )}
        </select>
        {materials?.length === 0 && (
          <small style={{ color: "#555" }}>
            No PDFs uploaded yet. A researcher can add one at{" "}
            <a href="/admin/materials">/admin/materials</a>.
          </small>
        )}
      </label>

      <fieldset style={{ border: "1px solid #ccc", padding: 12 }}>
        <legend>Which keyboard are you typing on?</legend>
        <label style={box}>
          <input
            type="radio"
            checked={keyboardType === "laptop"}
            onChange={() => setKeyboardType("laptop")}
          />
          The laptop&apos;s own keyboard
        </label>
        <label style={box}>
          <input
            type="radio"
            checked={keyboardType === "external"}
            onChange={() => setKeyboardType("external")}
          />
          A separate keyboard
        </label>
      </fieldset>

      <fieldset style={{ border: "1px solid #ccc", padding: 12 }}>
        <legend>Consent</legend>
        <label style={box}>
          <input
            type="checkbox"
            checked={consent.logging}
            onChange={() => toggle("logging")}
          />
          <span>
            Record how I type, edit and move around the page (timings only,
            never which keys). <strong>Required.</strong>
          </span>
        </label>
        <label style={box}>
          <input
            type="checkbox"
            checked={consent.storeText}
            onChange={() => toggle("storeText")}
          />
          Store the text of my notes and my questions to the AI.
        </label>
        <label style={box}>
          <input
            type="checkbox"
            checked={consent.camera}
            onChange={() => toggle("camera")}
          />
          Use my camera.
        </label>
        <label style={box}>
          <input
            type="checkbox"
            checked={consent.mic}
            onChange={() => toggle("mic")}
          />
          Use my microphone.
        </label>
      </fieldset>

      {error && (
        <p role="alert" style={{ color: "#b00020", margin: 0 }}>
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        style={{ padding: "10px 16px", fontSize: 16, cursor: "pointer" }}
      >
        {busy ? "Starting…" : "Start session"}
      </button>
    </form>
  );
}
