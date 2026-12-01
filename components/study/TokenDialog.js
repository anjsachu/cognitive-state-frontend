"use client";

// components/study/TokenDialog.js
// Asks for the admin token before "Start study" or "Researcher tools".
// The token is checked with the server and then only kept in memory for the next step.

import { useState } from "react";
import { verifyToken } from "./tools/adminApi.js";
import { Field, Icon, useEscape } from "./ui.js";

const TEXT = {
  start: {
    step: "Start study",
    intro: "A researcher enters the admin token to set up this session.",
  },
  tools: {
    step: "Researcher tools",
    intro:
      "Enter the admin token to manage lectures, session data and study settings.",
  },
};

export default function TokenDialog({ purpose, onUnlocked, onBack }) {
  const [token, setToken] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEscape(onBack);

  async function onSubmit(e) {
    e.preventDefault();
    const value = token.trim();
    if (!value) return setError("Enter the admin token.");
    setBusy(true);
    const problem = await verifyToken(value);
    setBusy(false);
    if (problem) return setError(problem);
    onUnlocked(value);
  }

  return (
    <div className="dialogBackdrop mandatoryBackdrop">
      <form
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="token-title"
        onSubmit={onSubmit}
      >
        <button
          type="button"
          className="dialogClose"
          onClick={onBack}
          aria-label="Back"
        >
          <Icon name="x" />
        </button>
        <span className="dialogIcon">
          <Icon name="unlock" size={22} />
        </span>
        <span className="modalStep">{TEXT[purpose].step}</span>
        <h2 id="token-title">Researcher access</h2>
        <p>{TEXT[purpose].intro}</p>
        <Field label="Admin token">
          <input
            type="password"
            autoFocus
            autoComplete="off"
            value={token}
            onChange={(e) => {
              setToken(e.target.value);
              setError(null);
            }}
            placeholder="Enter the admin token"
          />
        </Field>
        {error && (
          <p className="errorLine" role="alert">
            {error}
          </p>
        )}
        <div className="dialogActions">
          <button className="button primary" type="submit" disabled={busy}>
            <Icon name="unlock" /> {busy ? "Checking…" : "Continue"}
          </button>
        </div>
      </form>
    </div>
  );
}
