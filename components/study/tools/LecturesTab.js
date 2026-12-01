"use client";

// components/study/tools/LecturesTab.js
// Upload lecture PDFs and see the text found on each page.

import { useCallback, useEffect, useState } from "react";
import { Check, Field, Icon } from "../ui.js";

// "Lecture 3: Memory & Sleep" → "lecture-3-memory-sleep"
function toMaterialId(title) {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 61)
    .replace(/-+$/g, "");
}

function formatSize(bytes) {
  if (!bytes) return "–";
  return bytes > 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.round(bytes / 1024)} KB`;
}

const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function Lecture({ m }) {
  const [open, setOpen] = useState(false);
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
    try {
      const data = await api.json("/api/admin/materials", {
        method: "POST",
        form,
      });
      setMessage({
        error: false,
        text: `Saved "${data.material.title}" (${data.material.pageCount} pages). Participants can choose it now.`,
      });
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
          <small>Sessions that used the old file keep their data.</small>
        </Check>
        <div className="buttonRow">
          <button type="submit" className="button primary" disabled={uploading}>
            <Icon name="upload" />{" "}
            {uploading ? "Uploading and reading pages…" : "Upload"}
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
          <Lecture key={m.materialId} m={m} />
        ))}
      </div>
    </div>
  );
}
