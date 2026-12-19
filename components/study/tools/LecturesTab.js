"use client";

// components/study/tools/LecturesTab.js
// Upload lecture PDFs, see the text found on each page, see and remake each lecture's content map
// (sections, key ideas and items for micro-lessons, see lib/contentMap.js), and change its knowledge
// test (asked before and after reading, see components/study/KnowledgeTest.js and lib/quiz.js).
// After an upload the content map, and the quiz from it, are made straight away.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Field, Icon } from "../ui.js";
import {
  ContentMapPanel,
  describeMap,
  makeContentMap,
  summarise,
  useSeconds,
} from "../ContentMap.js";
import { parseQuiz } from "../../../lib/quiz.js";
import { toMaterialId } from "../../../lib/materialName.js";
import "../knowledgetest.css";

function formatSize(bytes) {
  if (!bytes) return "–";
  return bytes > 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.round(bytes / 1024)} KB`;
}

const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

const QUIZ_EXAMPLE = `1. Which source is the main label?
- The camera model's output
* The learner's answer to the probe
- The block condition

2. The next question ...`;

// The knowledge test of one lecture, written as text and checked while it is typed
function QuizEditor({ m, api, onSaved }) {
  const saved = m.quiz?.source ?? "";
  const [text, setText] = useState(saved);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const { questions, errors } = useMemo(() => parseQuiz(text), [text]);
  const changed = text.trim() !== saved.trim();

  // A new quiz from elsewhere (e.g. the content map made again): show it, unless there are unsaved edits
  const lastSaved = useRef(saved);
  useEffect(() => {
    if (saved === lastSaved.current) return;
    setText((current) =>
      current.trim() === lastSaved.current.trim() ? saved : current,
    );
    lastSaved.current = saved;
  }, [saved]);

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const data = await api.json("/api/admin/materials", {
        method: "PUT",
        body: { materialId: m.materialId, quiz: text },
      });
      await onSaved(); // the list first, so the message and the lecture's row agree
      setMessage({
        error: false,
        text: data.quiz
          ? `Saved: ${data.quiz.count} questions. Sessions started from now on use this test.`
          : "The test is removed. New sessions go straight to the lecture.",
      });
    } catch (err) {
      setMessage({ error: true, text: err.message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="quizEditor">
      <p>
        The same questions are asked before reading and again at the end, so the
        data shows what each participant learned. Write one question after the
        other, then its answers: a line starting with a dash (<code>-</code>) is
        a wrong answer, one starting with a star (<code>*</code>) the right one.
        &quot;I don&apos;t know&quot; is added to every question. Sessions keep
        the test as it was when they started. To remove the test, empty the box
        and save.
      </p>
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setMessage(null);
        }}
        placeholder={QUIZ_EXAMPLE}
        aria-label={`Knowledge test for ${m.title}`}
        spellCheck
      />
      {errors.length > 0 ? (
        <ul className="quizErrors" role="alert">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      ) : text.trim() ? (
        <span className="quizStatus good">
          {questions.length} question{questions.length === 1 ? "" : "s"}, each
          with &quot;I don&apos;t know&quot; added
        </span>
      ) : (
        <span className="quizStatus">
          No test: participants go straight to the lecture.
        </span>
      )}
      <div className="buttonRow">
        <button
          type="button"
          className="button primary"
          onClick={save}
          disabled={saving || !changed || errors.length > 0}
        >
          <Icon name="check" /> {saving ? "Saving…" : "Save the test"}
        </button>
      </div>
      {message && !message.error && (
        <div className="successMessage" role="status">
          <Icon name="check" />
          <span>{message.text}</span>
        </div>
      )}
      {message?.error && (
        <p className="errorLine" role="alert">
          {message.text}
        </p>
      )}
      {m.quiz && (
        <span className="quizMeta">
          Saved test: version {m.quiz.version}
          {m.quiz.updatedAt
            ? `, ${DAY.format(new Date(m.quiz.updatedAt))}`
            : ""}
          . The analysis keeps versions apart.
        </span>
      )}
    </div>
  );
}

function Lecture({ m, api, onSaved }) {
  const [open, setOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [quizOpen, setQuizOpen] = useState(false);
  const quizCount = m.quiz?.questions?.length ?? 0;
  const mapSize = summarise(m.contentMap);
  return (
    <article className="lectureRow">
      <div className="pdfIcon">PDF</div>
      <div className="lectureMain">
        <b>{m.title}</b>
        <span>
          {m.materialId}, {m.pageCount} pages, {formatSize(m.sizeBytes)}
          {m.updatedAt ? `, updated ${DAY.format(new Date(m.updatedAt))}` : ""}
        </span>
      </div>
      <a
        href={`/api/materials/${m.materialId}/file`}
        target="_blank"
        rel="noreferrer"
      >
        Open the PDF
      </a>
      <button
        type="button"
        className="textToggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="chevron" /> Text found on each page
      </button>
      {open && (
        <div className="pageTexts">
          {(m.pages ?? []).map((p) => (
            <div key={p.page}>
              <b>Page {p.page}</b>
              <p>
                {p.text
                  ? p.text.length > 400
                    ? `${p.text.slice(0, 400)}…`
                    : p.text
                  : "(no text found, probably a scanned image)"}
              </p>
            </div>
          ))}
        </div>
      )}
      <button
        type="button"
        className="textToggle mapToggle"
        aria-expanded={mapOpen}
        onClick={() => setMapOpen(!mapOpen)}
      >
        <Icon name="chevron" />{" "}
        {mapSize
          ? `Content map: ${mapSize.sections} sections`
          : "Content map: none yet"}
      </button>
      {mapOpen && (
        <ContentMapPanel material={m} api={api} onChanged={onSaved} />
      )}
      <button
        type="button"
        className="textToggle quizToggle"
        aria-expanded={quizOpen}
        onClick={() => setQuizOpen(!quizOpen)}
      >
        <Icon name="chevron" />{" "}
        {quizCount
          ? `Knowledge test: ${quizCount} questions`
          : "Knowledge test: none yet"}
      </button>
      {quizOpen && <QuizEditor m={m} api={api} onSaved={onSaved} />}
    </article>
  );
}

export default function LecturesTab({ api }) {
  const [materials, setMaterials] = useState(null);
  const [listError, setListError] = useState(null);

  const [title, setTitle] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [idEdited, setIdEdited] = useState(false);
  const [file, setFile] = useState(null);
  const [replace, setReplace] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [mapping, setMapping] = useState(null); // the lecture whose content map is being made
  const seconds = useSeconds(mapping !== null);

  const load = useCallback(async () => {
    setListError(null);
    try {
      const data = await api.json("/api/admin/materials");
      setMaterials(data.materials);
    } catch (err) {
      setListError(err.message);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  function onTitleChange(value) {
    setTitle(value);
    if (!idEdited) setMaterialId(toMaterialId(value));
  }

  async function onUpload(e) {
    e.preventDefault();
    setMessage(null);
    if (!file) return setMessage({ error: true, text: "Choose a PDF file." });

    const form = new FormData();
    form.append("file", file);
    form.append("title", title.trim());
    form.append("materialId", materialId.trim());
    form.append("replace", replace ? "true" : "false");

    setUploading(true);
    let saved = null;
    try {
      const data = await api.json("/api/admin/materials", {
        method: "POST",
        form,
      });
      saved = data.material;
      setTitle("");
      setMaterialId("");
      setIdEdited(false);
      setFile(null);
      setReplace(false);
      setFileInputKey((k) => k + 1); // clears the file picker
      await load();
    } catch (err) {
      setMessage({ error: true, text: err.message });
    } finally {
      setUploading(false);
    }
    if (!saved) return;

    // Then its content map and the quiz from it
    setMapping(saved.materialId);
    try {
      const data = await makeContentMap(api, saved.materialId);
      setMessage({
        error: false,
        text: `Saved "${saved.title}" (${saved.pageCount} pages) with its content map: ${describeMap(data.summary)} Participants can choose it now.`,
      });
    } catch (err) {
      setMessage({
        error: true,
        text: `Saved "${saved.title}" (${saved.pageCount} pages), but its content map couldn't be made: ${err.message} Try again under Content map below.`,
      });
    } finally {
      setMapping(null);
      await load();
    }
  }

  const count = materials?.length ?? 0;

  return (
    <div className="researchContent">
      <form onSubmit={onUpload} className="researchContent">
        <div className="contentHeading">
          <div>
            <h2>Add a lecture</h2>
            <p>
              Upload a PDF for participants to read during a session. Its text
              is stored too.
            </p>
          </div>
        </div>
        <div className="uploadGrid">
          <Field label="Title">
            <input
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
              placeholder="e.g. Gradient Descent Basics"
            />
          </Field>
          <Field
            label="ID"
            help="Made from the title. Lowercase letters, digits and dashes. Saved with every session."
          >
            <input
              value={materialId}
              onChange={(e) => {
                setMaterialId(e.target.value);
                setIdEdited(true);
              }}
              placeholder="gradient-descent-basics"
            />
          </Field>
        </div>
        <Field label="PDF file" help="Up to 50 MB and 500 pages.">
          <div className="fileDrop">
            <Icon name="upload" />
            <span>
              {file ? (
                <b>{file.name}</b>
              ) : (
                <>
                  <b>Choose a PDF</b> or drop it here
                </>
              )}
            </span>
            <input
              key={fileInputKey}
              type="file"
              accept="application/pdf,.pdf"
              aria-label="PDF file"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
        </Field>
        <Check checked={replace} onChange={setReplace}>
          Replace the lecture if this ID already exists
          <small>
            Sessions that used the old file keep their data. The content map and
            the quiz are made again.
          </small>
        </Check>
        <div className="buttonRow">
          <button
            type="submit"
            className="button primary"
            disabled={uploading || mapping !== null}
          >
            <Icon name="upload" />{" "}
            {uploading
              ? "Uploading and reading pages…"
              : mapping
                ? "Making the content map…"
                : "Upload"}
          </button>
        </div>
        {mapping && (
          <p className="help" role="status">
            Uploaded. Making the content map… {seconds} s. The AI reads the
            lecture and writes the items; this can take a minute or two.
          </p>
        )}
        {message && !message.error && (
          <div className="successMessage" role="status">
            <Icon name="check" />
            <span>{message.text}</span>
          </div>
        )}
        {message?.error && (
          <p className="errorLine" role="alert">
            {message.text}
          </p>
        )}
      </form>

      <div className="subsection">
        <div className="contentHeading">
          <div>
            <h2>Uploaded lectures</h2>
            <p>
              {materials === null
                ? "Loading…"
                : count === 0
                  ? "Nothing uploaded yet. Add a PDF above."
                  : `${count} lecture(s) available to participants.`}
            </p>
          </div>
        </div>
        {listError && (
          <p className="errorLine" role="alert">
            {listError}
          </p>
        )}
        {materials?.map((m) => (
          <Lecture key={m.materialId} m={m} api={api} onSaved={load} />
        ))}
      </div>
    </div>
  );
}
