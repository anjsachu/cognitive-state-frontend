"use client";

// components/study/SetupDialog.js
// "Set up the session": after the researcher entered the admin token, the participant
//   1. fills in their code, the lecture, the keyboard type and what they agree to, then
//   2. answers a few questions about themselves ("About you", see Questionnaires.js).
// The session starts after step 2; the answers are its first recorded event.
//
// In step 1 the researcher can also upload a PDF for this session: it is saved like any lecture,
// its content map and quiz are made (lib/contentMap.js), and it is chosen. Only the size of the
// map is shown here, never its items: they hold the quiz's answers and the participant sees this
// screen. Researcher tools → Lectures shows the whole map.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLogger } from "./LoggerProvider.js";
import {
  BACKGROUND_QUESTIONS,
  QuestionList,
  firstMissing,
} from "./Questionnaires.js";
import { describeMap, makeContentMap, useSeconds } from "./ContentMap.js";
import { createAdminApi } from "./tools/adminApi.js";
import {
  sessionMaterialId,
  titleFromFileName,
} from "../../lib/materialName.js";
import { Check, Field, Icon, useEscape } from "./ui.js";
import "./contentmap.css";

const NO_MATERIAL = "none";

// "Upload a PDF for this session": upload, then make the content map and the quiz
function SessionUpload({ api, onReady, onCancel, onBusy }) {
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState("");
  const [stage, setStage] = useState("choose"); // choose | uploading | mapping | failed
  const [saved, setSaved] = useState(null);
  const [error, setError] = useState(null);
  const seconds = useSeconds(stage === "mapping");

  useEffect(() => {
    onBusy(stage === "uploading" || stage === "mapping");
  }, [stage, onBusy]);
  useEffect(() => () => onBusy(false), [onBusy]); // closed (ready or cancelled): no longer busy

  async function map(material) {
    setStage("mapping");
    setError(null);
    try {
      const data = await makeContentMap(api, material.materialId);
      onReady(
        material.materialId,
        `"${material.title}" is ready: ${describeMap(data.summary)}`,
      );
    } catch (err) {
      setError(err.message);
      setStage("failed");
    }
  }

  async function upload() {
    setError(null);
    if (!file) return setError("Choose a PDF file.");
    const name = title.trim() || titleFromFileName(file.name) || "Lecture";
    const form = new FormData();
    form.append("file", file);
    form.append("title", name);
    form.append("materialId", sessionMaterialId(name));
    form.append("replace", "false");
    setStage("uploading");
    try {
      const data = await api.json("/api/admin/materials", {
        method: "POST",
        form,
      });
      setSaved(data.material);
      await map(data.material);
    } catch (err) {
      setError(err.message);
      setStage("choose");
    }
  }

  return (
    <div className="sessionUpload">
      {stage === "choose" && (
        <>
          <div className="sessionUploadRow">
            <input
              type="file"
              accept="application/pdf,.pdf"
              aria-label="PDF for this session"
              onChange={(e) => {
                const chosen = e.target.files?.[0] ?? null;
                setFile(chosen);
                if (chosen && !title) setTitle(titleFromFileName(chosen.name));
              }}
            />
          </div>
          <div className="sessionUploadRow">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title"
              aria-label="Title of the PDF"
            />
            <button
              type="button"
              className="button primary small"
              onClick={upload}
            >
              <Icon name="upload" /> Upload and prepare
            </button>
            <button
              type="button"
              className="button ghost small"
              onClick={onCancel}
            >
              Cancel
            </button>
          </div>
          <p className="help">
            The AI then makes its content map and the quiz (a minute or two).
            Check them in Researcher tools → Lectures, not here: the map holds
            the quiz&apos;s answers.
          </p>
        </>
      )}
      {stage === "uploading" && (
        <p role="status">Uploading and reading pages…</p>
      )}
      {stage === "mapping" && (
        <p role="status">
          Making the content map… {seconds} s. The AI reads the lecture and
          writes the quiz and the items for micro-lessons.
        </p>
      )}
      {stage === "failed" && (
        <>
          <p className="errorLine" role="alert">
            &quot;{saved?.title}&quot; is saved, but its content map
            couldn&apos;t be made: {error}
          </p>
          <div className="sessionUploadRow">
            <button
              type="button"
              className="button primary small"
              onClick={() => map(saved)}
            >
              Try again
            </button>
            <button
              type="button"
              className="button ghost small"
              onClick={() =>
                onReady(
                  saved.materialId,
                  `"${saved.title}" is chosen, without a content map: no quiz or micro-lessons.`,
                )
              }
            >
              Use it without a map
            </button>
          </div>
        </>
      )}
      {stage === "choose" && error && (
        <p className="errorLine" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export default function SetupDialog({ adminToken, onStarted, onBack }) {
  const { begin, log } = useLogger();
  const [step, setStep] = useState("form"); // form | about
  const [background, setBackground] = useState({});
  const [missing, setMissing] = useState(null);
  const [participantCode, setParticipantCode] = useState("");
  const [materials, setMaterials] = useState(null); // null = still loading
  const [materialId, setMaterialId] = useState(NO_MATERIAL);
  const [keyboardType, setKeyboardType] = useState("laptop");
  const [consent, setConsent] = useState({
    logging: false,
    storeText: false,
    camera: false,
    cameraFeatures: false,
    mic: false,
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [preparing, setPreparing] = useState(false); // a PDF for this session is being uploaded or mapped
  const [ready, setReady] = useState(null);
  const api = useMemo(() => createAdminApi(adminToken), [adminToken]);
  useEscape(
    busy || preparing
      ? null
      : step === "about"
        ? () => setStep("form")
        : onBack,
  );

  // Without the camera there are no face measurements to store
  const agree = (key) => (value) =>
    setConsent((c) => ({
      ...c,
      [key]: value,
      ...(key === "camera" && !value ? { cameraFeatures: false } : {}),
    }));

  // The lectures a researcher has uploaded; choose: the one to choose afterwards
  const loadMaterials = useCallback(async (choose = null) => {
    try {
      const data = await (await fetch("/api/materials")).json();
      const list = data.materials ?? [];
      setMaterials(list);
      if (choose) setMaterialId(choose);
      else
        setMaterialId((current) =>
          current === NO_MATERIAL && list.length > 0
            ? list[0].materialId
            : current,
        );
    } catch {
      setMaterials((current) => current ?? []);
    }
  }, []);

  useEffect(() => {
    loadMaterials();
  }, [loadMaterials]);

  const code = participantCode.trim().toUpperCase();
  const chosen = materials?.find((m) => m.materialId === materialId) ?? null;

  // Step 1 → step 2
  function onNext(e) {
    e.preventDefault();
    setError(null);
    if (preparing) return setError("Wait until the PDF is ready.");
    if (!/^P\d{3,4}$/.test(code))
      return setError("Enter a participant code like P001.");
    if (!consent.logging)
      return setError(
        "To take part, please agree to the recording of how you type.",
      );
    setStep("about");
  }

  // Step 2: start the session, then record the answers
  async function onStart(e) {
    e.preventDefault();
    setError(null);
    const gap = firstMissing(BACKGROUND_QUESTIONS, background);
    if (gap) {
      setMissing(gap.key);
      document
        .getElementById(`about-${gap.key}`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
      return setError(
        "Please answer every question (you can choose “Prefer not to say” where it is offered).",
      );
    }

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
      log("questionnaire", {
        target: "page",
        label: "background",
        ...background,
      });
      onStarted();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const heading = (
    <div className="setupDialogHeading">
      <div>
        <span className="modalStep">
          Start study · step {step === "form" ? 1 : 2} of 2
        </span>
        <h1 id="setup-title">
          {step === "form" ? "Set up the session" : "About you"}
        </h1>
      </div>
      <span className="setupStatus">
        <Icon name="check" /> Researcher access
      </span>
    </div>
  );

  if (step === "about") {
    return (
      <div className="dialogBackdrop mandatoryBackdrop">
        <div
          className="setupDialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="setup-title"
        >
          {heading}
          <form className="startForm" onSubmit={onStart} noValidate>
            <div className="introBlock">
              <h2>Before you start</h2>
              <p>
                They help us understand differences in how people type and read.
                This takes about a minute.
              </p>
            </div>
            <QuestionList
              questions={BACKGROUND_QUESTIONS}
              answers={background}
              onChange={(next) => {
                setBackground(next);
                setMissing(null);
                setError(null);
              }}
              idPrefix="about"
              missing={missing}
            />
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
                onClick={() => setStep("form")}
                disabled={busy}
              >
                Back
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="dialogBackdrop mandatoryBackdrop">
      <div
        className="setupDialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="setup-title"
      >
        {heading}

        <form className="startForm" onSubmit={onNext} noValidate>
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
                onChange={(e) => {
                  setMaterialId(e.target.value);
                  setReady(null);
                }}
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
          {materials?.length === 0 && !uploadOpen && (
            <p className="help">
              No lecture uploaded yet. Upload a PDF for this session below.
            </p>
          )}
          {chosen && !uploadOpen && !ready && (
            <p className="help" data-testid="material-prepared">
              {chosen.mapSections
                ? `Content map: ${chosen.mapSections} sections${chosen.quizQuestions ? `, quiz of ${chosen.quizQuestions} questions` : ", no quiz"}.`
                : `No content map${chosen.quizQuestions ? `; quiz of ${chosen.quizQuestions} questions` : ": no quiz or micro-lessons"}. Make one in Researcher tools → Lectures.`}
            </p>
          )}
          {ready && !uploadOpen && (
            <div className="successMessage" role="status">
              <Icon name="check" />
              <span>{ready}</span>
            </div>
          )}
          {uploadOpen ? (
            <SessionUpload
              api={api}
              onBusy={setPreparing}
              onCancel={() => setUploadOpen(false)}
              onReady={async (id, text) => {
                await loadMaterials(id);
                setReady(text);
                setUploadOpen(false);
              }}
            />
          ) : (
            <button
              type="button"
              className="uploadLink"
              onClick={() => {
                setReady(null);
                setUploadOpen(true);
              }}
            >
              + Upload a PDF for this session
            </button>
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
              <small>
                No picture is saved, only what the camera models estimate (e.g.
                alert or drowsy).
              </small>
            </Check>
            <Check
              checked={consent.cameraFeatures}
              onChange={agree("cameraFeatures")}
              disabled={!consent.camera}
            >
              Also store the face measurements the camera models use.
              <small>
                10 times a second while the camera is on: 20 points around the
                eyes and lips, the position and turn of the head, and 52
                face-expression scores. Never a picture. They help train better
                camera models. Optional.
              </small>
            </Check>
            <Check checked={consent.mic} onChange={agree("mic")}>
              Use my microphone.
              <small>
                No sound is saved, only what the voice model estimates (e.g.
                neutral or happy).
              </small>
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
              disabled={preparing}
            >
              Next <Icon name="arrow" />
            </button>
            <button
              type="button"
              className="button ghost"
              onClick={onBack}
              disabled={preparing}
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
