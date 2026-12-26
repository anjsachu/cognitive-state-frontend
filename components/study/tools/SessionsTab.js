"use client";

// components/study/tools/SessionsTab.js
// Download the data for Python (also the camera-feature dataset), see and check every session,
// delete a single test session, or remove everything about one participant.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Icon, cx } from "../ui.js";

const DATE = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatDate(value) {
  return value ? DATE.format(new Date(value)) : "–";
}

function length(s) {
  if (!s.endedAt) return "–";
  const minutes = Math.round(
    (new Date(s.endedAt) - new Date(s.serverStartedAt)) / 60000,
  );
  return minutes < 1 ? "< 1 min" : `${minutes} min`;
}

// The camera-feature dataset of a session: how much is stored
function cameraData(s) {
  if (!s.consent?.cameraFeatures) return "Not stored";
  const frames = s.cameraFeatureFrames ?? 0;
  if (frames === 0) return "None yet";
  const minutes = frames / 600; // 10 frames a second
  const mb = (s.cameraFeatureBytes ?? 0) / (1024 * 1024);
  return `${minutes < 1 ? "< 1" : Math.round(minutes)} min, ${mb < 0.1 ? "< 0.1" : mb.toFixed(1)} MB`;
}

const cameraNote = (deleted) =>
  deleted.cameraChunks ? `, ${deleted.cameraChunks} camera data chunk(s)` : "";

function status(s) {
  if (s.status === "active") return { kind: "running", text: "Running" };
  if (s.endReason === "timeout") return { kind: "timed", text: "Timed out" };
  const text = {
    completed: "Finished",
    tab_closed: "Tab closed",
    withdrawn: "Withdrawn",
  }[s.endReason];
  return { kind: null, text: text ?? "Ended" };
}

function CheckCell({ result, onCheck }) {
  if (result === undefined) {
    return (
      <button type="button" className="tableLink" onClick={onCheck}>
        Check
      </button>
    );
  }
  if (result === "checking") return "Checking…";
  if (result.error) return <span className="bad">{result.error}</span>;
  if (result.allPassed) {
    return (
      <span className="good">
        <Icon name="check" size={15} /> All good
      </span>
    );
  }
  const failed = result.checks.filter((c) => !c.passed);
  return (
    <details>
      <summary className="bad">✗ {failed.length} problem(s)</summary>
      <ul className="problems">
        {failed.map((c) => (
          <li key={c.name}>
            {c.name}: {c.detail}
          </li>
        ))}
      </ul>
    </details>
  );
}

export default function SessionsTab({ api }) {
  const [data, setData] = useState(null); // { sessions, total, timedOut }
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [query, setQuery] = useState("");
  const [withText, setWithText] = useState(true);
  const [downloading, setDownloading] = useState(null);
  const [checks, setChecks] = useState({}); // sessionId → "checking" | result | { error }
  const [confirmSession, setConfirmSession] = useState(null);
  const [removeCode, setRemoveCode] = useState("");
  const [removeTyped, setRemoveTyped] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const result = await api.json("/api/admin/sessions");
      setData(result);
      if (result.timedOut > 0) {
        setNotice({
          text: `${result.timedOut} session(s) left open for over 3 hours were ended automatically.`,
        });
      }
    } catch (err) {
      setError(err.message);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  const participants = useMemo(
    () =>
      [...new Set((data?.sessions ?? []).map((s) => s.participantCode))].sort(),
    [data],
  );

  const shown = useMemo(() => {
    const q = query.trim().toUpperCase();
    return (data?.sessions ?? []).filter(
      (s) => !q || s.participantCode.includes(q),
    );
  }, [data, query]);

  const running = (data?.sessions ?? []).filter(
    (s) => s.status === "active",
  ).length;
  const textParam = withText ? {} : { text: "no" };
  const noDownload = downloading !== null;

  async function download(params, key) {
    setError(null);
    setDownloading(key);
    try {
      await api.download(params);
    } catch (err) {
      setError(`Download failed: ${err.message}`);
    } finally {
      setDownloading(null);
    }
  }

  async function runCheck(sessionId) {
    setChecks((c) => ({ ...c, [sessionId]: "checking" }));
    try {
      const result = await api.json(`/api/admin/check?sessionId=${sessionId}`);
      setChecks((c) => ({ ...c, [sessionId]: result }));
    } catch (err) {
      setChecks((c) => ({ ...c, [sessionId]: { error: err.message } }));
    }
  }

  async function deleteSession(s) {
    setBusy(true);
    try {
      const { deleted } = await api.json(
        `/api/admin/sessions?sessionId=${s.sessionId}`,
        { method: "DELETE" },
      );
      setNotice({
        text: `Deleted a session of ${deleted.participantCode} (${deleted.events} events${cameraNote(deleted)}).`,
      });
      setConfirmSession(null);
      await load();
    } catch (err) {
      setNotice({ error: true, text: err.message });
    } finally {
      setBusy(false);
    }
  }

  async function deleteParticipant(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const { deleted } = await api.json(
        `/api/admin/sessions?participantCode=${removeCode}`,
        { method: "DELETE" },
      );
      setNotice({
        text: `Deleted all data of ${deleted.participantCode}: ${deleted.sessions} session(s), ${deleted.events} events${cameraNote(deleted)}.`,
      });
      setRemoveCode("");
      setRemoveTyped("");
      await load();
    } catch (err) {
      setNotice({ error: true, text: err.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="researchContent">
      {notice && (
        <div
          className={cx("successMessage", notice.error && "errorMessage")}
          role="status"
        >
          <Icon name={notice.error ? "warning" : "check"} />
          <span>{notice.text}</span>
        </div>
      )}

      <div className="contentHeading">
        <div>
          <h2>Download for Python</h2>
          <p>CSV files for the analysis scripts.</p>
        </div>
      </div>
      <div className="buttonRow">
        <button
          type="button"
          className="button secondary"
          disabled={noDownload}
          onClick={() => download({ what: "sessions" }, "sessions")}
        >
          <Icon name="download" />{" "}
          {downloading === "sessions" ? "Preparing…" : "Sessions"}
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={noDownload}
          onClick={() => download({ what: "events", ...textParam }, "events")}
        >
          <Icon name="download" />{" "}
          {downloading === "events" ? "Preparing…" : "Events of all sessions"}
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={noDownload}
          onClick={() => download({ what: "pages" }, "pages")}
        >
          <Icon name="download" />{" "}
          {downloading === "pages" ? "Preparing…" : "Lecture page texts"}
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={noDownload}
          onClick={() => download({ what: "sections" }, "sections")}
          title="Where each section of each session's lecture starts and ends: reading.py and features.py need it"
        >
          <Icon name="download" />{" "}
          {downloading === "sections"
            ? "Preparing…"
            : "Sections of each session"}
        </button>
        <button
          type="button"
          className="button secondary"
          disabled={noDownload}
          onClick={() => download({ what: "camera" }, "camera")}
          title="The face measurements of the sessions whose participant agreed to store them: camera.py unpacks them"
        >
          <Icon name="download" />{" "}
          {downloading === "camera" ? "Preparing…" : "Camera data"}
        </button>
      </div>
      <Check
        checked={!withText}
        onChange={(leaveOut) => setWithText(!leaveOut)}
      >
        Leave out the texts of notes, AI questions and answers
        <small>
          For sharing the data. The analysis script needs the texts, so keep
          this off for your own use.
        </small>
      </Check>

      <div className="subsection">
        <div className="tableTools">
          <label className="searchBox">
            <Icon name="search" />
            <input
              aria-label="Find a participant"
              placeholder="Find a participant, e.g. P001"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <button type="button" className="button secondary" onClick={load}>
            <Icon name="refresh" /> Refresh
          </button>
        </div>
        {data && (
          <p className="resultLine">
            {data.total} session(s)
            {running > 0 ? `, ${running} running right now` : ""}. Newest first.
          </p>
        )}
        {error && (
          <p className="errorLine" role="alert">
            {error}
          </p>
        )}
        {!data && !error && <p className="resultLine">Loading…</p>}
        {data?.total === 0 && (
          <p className="resultLine">
            No sessions yet. They appear here once someone starts one.
          </p>
        )}
        {data && data.total > 0 && shown.length === 0 && (
          <p className="resultLine">No session matches “{query}”.</p>
        )}

        {shown.length > 0 && (
          <div className="tableWrap">
            <table>
              <thead>
                <tr>
                  <th>Participant</th>
                  <th>Started</th>
                  <th>Length</th>
                  <th>Lecture</th>
                  <th>Status</th>
                  <th>Events</th>
                  <th>Texts</th>
                  <th>Camera data</th>
                  <th>Data check</th>
                  <th>
                    <span className="srOnly">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((s) => {
                  const st = status(s);
                  return (
                    <tr key={s.sessionId} data-session={s.sessionId}>
                      <td>
                        <b>{s.participantCode}</b>
                      </td>
                      <td>{formatDate(s.serverStartedAt)}</td>
                      <td>{length(s)}</td>
                      <td>
                        {s.materialId && s.materialId !== "none"
                          ? s.materialId
                          : "Notes only"}
                      </td>
                      <td>
                        <span className={cx("status", st.kind)}>{st.text}</span>
                      </td>
                      <td className="number">{s.eventCount ?? 0}</td>
                      <td>{s.consent?.storeText ? "Stored" : "Not stored"}</td>
                      <td>{cameraData(s)}</td>
                      <td>
                        <CheckCell
                          result={checks[s.sessionId]}
                          onCheck={() => runCheck(s.sessionId)}
                        />
                      </td>
                      <td>
                        {confirmSession === s.sessionId ? (
                          <div className="inlineConfirm">
                            Delete this session?
                            <button
                              type="button"
                              className="button danger small"
                              onClick={() => deleteSession(s)}
                              disabled={busy}
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              className="button ghost small"
                              onClick={() => setConfirmSession(null)}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="rowActions">
                            <button
                              type="button"
                              className="tableLink"
                              disabled={noDownload}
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
                            {s.cameraFeatureChunks > 0 && (
                              <button
                                type="button"
                                className="tableLink"
                                disabled={noDownload}
                                onClick={() =>
                                  download(
                                    { what: "camera", sessionId: s.sessionId },
                                    `camera-${s.sessionId}`,
                                  )
                                }
                              >
                                {downloading === `camera-${s.sessionId}`
                                  ? "Preparing…"
                                  : "Camera CSV"}
                              </button>
                            )}
                            <button
                              type="button"
                              className="dangerLink"
                              onClick={() => setConfirmSession(s.sessionId)}
                              aria-label={`Delete session of ${s.participantCode} started ${formatDate(s.serverStartedAt)}`}
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <form className="dangerZone" onSubmit={deleteParticipant}>
        <div>
          <h2>Remove a participant</h2>
          <p>
            Deletes every session, event, note and camera measurement of one
            participant, for example when someone withdraws from the study. This
            can&apos;t be undone. Files you already downloaded are not affected,
            so delete them there too.
          </p>
        </div>
        <div className="dangerControls">
          <select
            value={removeCode}
            onChange={(e) => {
              setRemoveCode(e.target.value);
              setRemoveTyped("");
            }}
            aria-label="Participant to remove"
          >
            <option value="">Choose a participant…</option>
            {participants.map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
          <input
            value={removeTyped}
            onChange={(e) => setRemoveTyped(e.target.value)}
            placeholder={
              removeCode
                ? `Type ${removeCode} to confirm`
                : "Type the participant code to confirm"
            }
            aria-label="Type the participant code to confirm"
            autoComplete="off"
            disabled={!removeCode}
          />
          <button
            type="submit"
            className="button danger"
            disabled={
              busy ||
              !removeCode ||
              removeTyped.trim().toUpperCase() !== removeCode
            }
          >
            <Icon name="trash" />{" "}
            {removeCode
              ? `Delete all data of ${removeCode}`
              : "Delete all data"}
          </button>
        </div>
      </form>
    </div>
  );
}
