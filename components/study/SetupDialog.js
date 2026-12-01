"use client";

// components/study/SetupDialog.js
// "Set up the session": after the researcher entered the admin token, the participant
// fills in their code, the lecture, the keyboard type and what they agree to.

import { useEffect, useState } from "react";
import { useLogger } from "./LoggerProvider.js";
import { Check, Field, Icon, useEscape } from "./ui.js";

const NO_MATERIAL = "none";

export default function SetupDialog({ adminToken, onStarted, onBack }) {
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
  useEscape(busy ? null : onBack);

  const agree = (key) => (value) => setConsent((c) => ({ ...c, [key]: value }));

  // The lectures a researcher has uploaded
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
      return setError(
        "To take part, please agree to the recording of how you type.",
      );

    const material = materials?.find((m) => m.materialId === materialId);
    setBusy(true);
    try {
      await begin({
        participantCode: code,
        materialId,
        materialTitle: material?.title ?? null,
        consent,
        keyboardType,
        adminToken,
      });
      onStarted();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="dialogBackdrop mandatoryBackdrop">
      <div
        className="setupDialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="setup-title"
      >
        <div className="setupDialogHeading">
          <div>
            <span className="modalStep">Start study</span>
            <h1 id="setup-title">Set up the session</h1>
          </div>
          <span className="setupStatus">
            <Icon name="check" /> Researcher access
          </span>
        </div>

        <form className="startForm" onSubmit={onSubmit} noValidate>
          <div className="introBlock">
            <h2>Start a study session</h2>
            <p>
              You will read a lecture and take notes. Fill this in together with
              the researcher.
            </p>
          </div>

          <div className="fieldGrid">
            <Field label="Participant code">
              <input
                value={participantCode}
                onChange={(e) => setParticipantCode(e.target.value)}
                placeholder="P001"
                autoComplete="off"
                autoFocus
              />
            </Field>
            <Field label="Material">
              <select
                value={materialId}
                onChange={(e) => setMaterialId(e.target.value)}
                disabled={materials === null}
              >
                {materials === null && (
                  <option value={NO_MATERIAL}>Loading…</option>
                )}
                {materials?.map((m) => (
                  <option key={m.materialId} value={m.materialId}>
                    {m.title} ({m.pageCount} pages)
                  </option>
                ))}
                {materials !== null && (
                  <option value={NO_MATERIAL}>No lecture (notes only)</option>
                )}
              </select>
            </Field>
          </div>
          {materials?.length === 0 && (
            <p className="help">
              No lecture uploaded yet. Add one under Researcher tools →
              Lectures.
            </p>
          )}

          <fieldset>
            <legend>Which keyboard are you typing on?</legend>
            <label className="radioRow">
              <input
                type="radio"
                name="keyboard"
                checked={keyboardType === "laptop"}
                onChange={() => setKeyboardType("laptop")}
              />
              The laptop&apos;s own keyboard
            </label>
            <label className="radioRow">
              <input
                type="radio"
                name="keyboard"
                checked={keyboardType === "external"}
                onChange={() => setKeyboardType("external")}
              />
              A separate keyboard
            </label>
          </fieldset>

          <fieldset>
            <legend>What you agree to</legend>
            <Check checked={consent.logging} onChange={agree("logging")}>
              Record how I type, edit and move around the page (timings only,
              never which keys).
              <small>Needed to take part.</small>
            </Check>
            <Check checked={consent.storeText} onChange={agree("storeText")}>
              Store the text of my notes and my questions to the AI.
            </Check>
            <Check checked={consent.camera} onChange={agree("camera")}>
              Use my camera.
            </Check>
            <Check checked={consent.mic} onChange={agree("mic")}>
              Use my microphone.
            </Check>
          </fieldset>

          {error && (
            <p className="errorLine" role="alert">
              {error}
            </p>
          )}

          <div className="formActions">
            <button
              className="button primary startButton"
              type="submit"
              disabled={busy}
            >
              {busy ? "Starting…" : "Start session"} <Icon name="arrow" />
            </button>
            <button
              type="button"
              className="button ghost"
              onClick={onBack}
              disabled={busy}
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
