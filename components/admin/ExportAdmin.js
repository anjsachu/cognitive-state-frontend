"use client";

// components/admin/ExportAdmin.js
// See all sessions, check that each one was stored correctly, download CSV files.
// Needs the ADMIN_TOKEN (remembered for this browser tab, shared with the materials page).

import { useCallback, useEffect, useState } from "react";

const TOKEN_KEY = "studylog:adminToken";
const section = {
  border: "1px solid #ddd",
  borderRadius: 8,
  padding: 16,
  display: "grid",
  gap: 12,
};
const cell = {
  padding: "6px 8px",
  borderBottom: "1px solid #eee",
  textAlign: "left",
  verticalAlign: "top",
};

function readSaved() {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

function save(token) {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // storage blocked: the token just won't be remembered
  }
}

async function errorText(res) {
  const data = await res.json().catch(() => ({}));
  return (data.errors ?? [`Request failed (${res.status})`]).join(" ");
}

function formatDate(value) {
  return value ? new Date(value).toLocaleString() : "–";
}

function minutesBetween(start, end) {
  if (!start || !end) return "–";
  const minutes = Math.round((new Date(end) - new Date(start)) / 60000);
  return minutes < 1 ? "< 1 min" : `${minutes} min`;
}

export default function ExportAdmin() {
  const [token, setToken] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [list, setList] = useState(null); // { sessions, total }
  const [error, setError] = useState(null);
  const [withText, setWithText] = useState(true);
  const [downloading, setDownloading] = useState(null);
  const [checks, setChecks] = useState({}); // sessionId → "checking" | result | { error }

  useEffect(() => {
    const saved = readSaved();
    if (saved) {
      setToken(saved);
      setTokenInput(saved);
    }
  }, []);

  const loadSessions = useCallback(async (useToken) => {
    setError(null);
    try {
      const res = await fetch("/api/admin/sessions", {
        headers: { "x-admin-token": useToken },
      });
      if (!res.ok) throw new Error(await errorText(res));
      setList(await res.json());
    } catch (err) {
      setList(null);
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    if (token) loadSessions(token);
  }, [token, loadSessions]);

  function onTokenSubmit(e) {
    e.preventDefault();
    const value = tokenInput.trim();
    save(value);
    setToken(value);
  }

  function forgetToken() {
    save("");
    setToken("");
    setTokenInput("");
    setList(null);
    setError(null);
  }

  // Downloads through fetch, so the token stays out of the address bar and browser history
  async function download(params, key) {
    setError(null);
    setDownloading(key);
    try {
      const res = await fetch(
        `/api/admin/export?${new URLSearchParams(params)}`,
        {
          headers: { "x-admin-token": token },
        },
      );
      if (!res.ok) throw new Error(await errorText(res));
      const blob = await res.blob();
      const name =
        /filename="([^"]+)"/.exec(
          res.headers.get("Content-Disposition") ?? "",
        )?.[1] ?? "export.csv";
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (err) {
      setError(`Download failed: ${err.message}`);
    } finally {
      setDownloading(null);
    }
  }

  async function runCheck(sessionId) {
    setChecks((c) => ({ ...c, [sessionId]: "checking" }));
    try {
      const res = await fetch(`/api/admin/check?sessionId=${sessionId}`, {
        headers: { "x-admin-token": token },
      });
      if (!res.ok) throw new Error(await errorText(res));
      const result = await res.json();
      setChecks((c) => ({ ...c, [sessionId]: result }));
    } catch (err) {
      setChecks((c) => ({ ...c, [sessionId]: { error: err.message } }));
    }
  }

  const textParam = withText ? {} : { text: "no" };

  return (
    <div style={{ display: "grid", gap: 24 }}>
      <h1 style={{ margin: 0, fontSize: 24 }}>Sessions and export</h1>

      {/* 1. Admin token */}
      <section style={section}>
        <h2 style={{ margin: 0, fontSize: 18 }}>1. Admin token</h2>
        {token ? (
          <p style={{ margin: 0 }}>
            Token entered.{" "}
            <button type="button" onClick={forgetToken}>
              Forget token
            </button>
          </p>
        ) : (
          <form onSubmit={onTokenSubmit} style={{ display: "flex", gap: 8 }}>
            <input
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="ADMIN_TOKEN from .env.local"
              autoComplete="off"
              aria-label="Admin token"
              style={{ padding: 8, fontSize: 15, flex: 1 }}
            />
            <button type="submit">Use token</button>
          </form>
        )}
        {error && (
          <p role="alert" style={{ margin: 0, color: "#b00020" }}>
            {error}
          </p>
        )}
      </section>

      {/* 2. Download everything */}
      <section style={{ ...section, opacity: token ? 1 : 0.5 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>2. Download CSV files</h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            disabled={!token || downloading !== null}
            onClick={() => download({ what: "sessions" }, "sessions")}
          >
            {downloading === "sessions"
              ? "Preparing…"
              : "Sessions (one row per session)"}
          </button>
          <button
            type="button"
            disabled={!token || downloading !== null}
            onClick={() => download({ what: "events", ...textParam }, "events")}
          >
            {downloading === "events" ? "Preparing…" : "Events of all sessions"}
          </button>
          <button
            type="button"
            disabled={!token || downloading !== null}
            onClick={() => download({ what: "pages" }, "pages")}
          >
            {downloading === "pages" ? "Preparing…" : "Lecture page texts"}
          </button>
        </div>
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input
            type="checkbox"
            checked={!withText}
            onChange={() => setWithText((w) => !w)}
            disabled={!token}
          />
          Leave out the texts of notes, AI questions and answers (for sharing
          the data)
        </label>
        <small style={{ color: "#555" }}>
          Texts are only there for participants who agreed to text storage. Load
          the files in Python with <code>pandas.read_csv</code>.
        </small>
      </section>

      {/* 3. Sessions */}
      <section style={section}>
        <h2 style={{ margin: 0, fontSize: 18 }}>
          3. Sessions{" "}
          {list && (
            <span style={{ fontWeight: "normal", fontSize: 14, color: "#555" }}>
              (showing {list.sessions.length} of {list.total}, newest first)
            </span>
          )}
        </h2>
        {!token && (
          <p style={{ margin: 0 }}>Enter the admin token to see them.</p>
        )}
        {token && !list && !error && <p style={{ margin: 0 }}>Loading…</p>}
        {list?.sessions.length === 0 && (
          <p style={{ margin: 0 }}>No sessions yet.</p>
        )}
        {list?.sessions.length > 0 && (
          <div style={{ overflowX: "auto" }}>
            <table
              style={{
                borderCollapse: "collapse",
                width: "100%",
                fontSize: 14,
              }}
            >
              <thead>
                <tr>
                  {[
                    "Participant",
                    "Started",
                    "Length",
                    "Material",
                    "Status",
                    "Events",
                    "Text",
                    "Data check",
                    "",
                  ].map((h) => (
                    <th
                      key={h}
                      style={{ ...cell, borderBottom: "2px solid #ddd" }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.sessions.map((s) => {
                  const result = checks[s.sessionId];
                  return (
                    <tr key={s.sessionId} data-session={s.sessionId}>
                      <td style={cell}>
                        <strong>{s.participantCode}</strong>
                      </td>
                      <td style={cell}>{formatDate(s.serverStartedAt)}</td>
                      <td style={cell}>
                        {minutesBetween(s.serverStartedAt, s.endedAt)}
                      </td>
                      <td style={cell}>
                        {s.materialId && s.materialId !== "none"
                          ? s.materialId
                          : "–"}
                      </td>
                      <td style={cell}>
                        {s.status}
                        {s.endReason ? ` (${s.endReason})` : ""}
                      </td>
                      <td style={cell}>{s.eventCount ?? 0}</td>
                      <td style={cell}>
                        {s.consent?.storeText ? "yes" : "no"}
                      </td>
                      <td style={cell}>
                        {result === undefined && (
                          <button
                            type="button"
                            onClick={() => runCheck(s.sessionId)}
                          >
                            Check
                          </button>
                        )}
                        {result === "checking" && "Checking…"}
                        {result?.error && (
                          <span style={{ color: "#b00020" }}>
                            {result.error}
                          </span>
                        )}
                        {result?.allPassed === true && (
                          <span style={{ color: "#1b5e20" }}>✓ all passed</span>
                        )}
                        {result?.allPassed === false && (
                          <details>
                            <summary
                              style={{ color: "#b00020", cursor: "pointer" }}
                            >
                              ✗ {result.checks.filter((c) => !c.passed).length}{" "}
                              problem(s)
                            </summary>
                            <ul style={{ margin: "4px 0", paddingLeft: 18 }}>
                              {result.checks
                                .filter((c) => !c.passed)
                                .map((c) => (
                                  <li key={c.name}>
                                    {c.name}: {c.detail}
                                  </li>
                                ))}
                            </ul>
                          </details>
                        )}
                      </td>
                      <td style={cell}>
                        <button
                          type="button"
                          disabled={downloading !== null}
                          onClick={() =>
                            download(
                              {
                                what: "events",
                                sessionId: s.sessionId,
                                ...textParam,
                              },
                              s.sessionId,
                            )
                          }
                        >
                          {downloading === s.sessionId
                            ? "Preparing…"
                            : "Events CSV"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
