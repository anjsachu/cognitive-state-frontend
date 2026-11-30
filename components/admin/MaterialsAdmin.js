"use client";

// components/admin/MaterialsAdmin.js
// Upload lecture PDFs and see what is stored. Needs the ADMIN_TOKEN.

import { useCallback, useEffect, useState } from "react";

const TOKEN_KEY = "studylog:adminToken"; // kept only for this browser tab
const section = {
  border: "1px solid #ddd",
  borderRadius: 8,
  padding: 16,
  display: "grid",
  gap: 12,
};
const field = { display: "grid", gap: 4 };
const input = { padding: 8, fontSize: 15 };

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

function formatSize(bytes) {
  if (!bytes) return "–";
  return bytes > 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.round(bytes / 1024)} KB`;
}

async function readResponse(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(
      (data.errors ?? [`Request failed (${res.status})`]).join(" "),
    );
  }
  return data;
}

export default function MaterialsAdmin() {
  const [token, setToken] = useState("");
  const [tokenInput, setTokenInput] = useState("");
  const [materials, setMaterials] = useState(null);
  const [listError, setListError] = useState(null);

  const [title, setTitle] = useState("");
  const [materialId, setMaterialId] = useState("");
  const [idEdited, setIdEdited] = useState(false);
  const [file, setFile] = useState(null);
  const [replace, setReplace] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState(null);
  const [fileInputKey, setFileInputKey] = useState(0);

  // Remember the token for this tab only
  useEffect(() => {
    const saved = readSaved();
    if (saved) {
      setToken(saved);
      setTokenInput(saved);
    }
  }, []);

  const loadMaterials = useCallback(async (useToken) => {
    setListError(null);
    try {
      const res = await fetch("/api/admin/materials", {
        headers: { "x-admin-token": useToken },
      });
      const data = await readResponse(res);
      setMaterials(data.materials);
    } catch (err) {
      setMaterials(null);
      setListError(err.message);
    }
  }, []);

  useEffect(() => {
    if (token) loadMaterials(token);
  }, [token, loadMaterials]);

  function onTokenSubmit(e) {
    e.preventDefault();
    const value = tokenInput.trim();
    save(value);
    setToken(value);
  }

  function signOut() {
    save("");
    setToken("");
    setTokenInput("");
    setMaterials(null);
    setListError(null);
  }

  function onTitleChange(value) {
    setTitle(value);
    if (!idEdited) setMaterialId(toMaterialId(value));
  }

  async function onUpload(e) {
    e.preventDefault();
    setUploadMessage(null);
    if (!file)
      return setUploadMessage({ error: true, text: "Choose a PDF file." });

    const form = new FormData();
    form.append("file", file);
    form.append("title", title.trim());
    form.append("materialId", materialId.trim());
    form.append("replace", replace ? "true" : "false");

    setUploading(true);
    try {
      const res = await fetch("/api/admin/materials", {
        method: "POST",
        headers: { "x-admin-token": token },
        body: form,
      });
      const data = await readResponse(res);
      setUploadMessage({
        error: false,
        text: `Saved "${data.material.title}" (${data.material.pageCount} pages) as ${data.material.materialId}.`,
      });
      setTitle("");
      setMaterialId("");
      setIdEdited(false);
      setFile(null);
      setReplace(false);
      setFileInputKey((k) => k + 1); // clears the file picker
      await loadMaterials(token);
    } catch (err) {
      setUploadMessage({ error: true, text: err.message });
    } finally {
      setUploading(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: 24 }}>
      <h1 style={{ margin: 0, fontSize: 24 }}>Study materials</h1>

      {/* 1. Admin token */}
      <section style={section}>
        <h2 style={{ margin: 0, fontSize: 18 }}>1. Admin token</h2>
        {token ? (
          <p style={{ margin: 0 }}>
            Token entered.{" "}
            <button type="button" onClick={signOut}>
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
              style={{ ...input, flex: 1 }}
            />
            <button type="submit">Use token</button>
          </form>
        )}
        {listError && (
          <p style={{ margin: 0, color: "#b00020" }}>{listError}</p>
        )}
      </section>

      {/* 2. Upload */}
      <section style={{ ...section, opacity: token ? 1 : 0.5 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>2. Upload a PDF</h2>
        <form onSubmit={onUpload} style={{ display: "grid", gap: 12 }}>
          <label style={field}>
            Title
            <input
              value={title}
              onChange={(e) => onTitleChange(e.target.value)}
              placeholder="Lecture 3: Memory"
              disabled={!token}
              style={input}
            />
          </label>
          <label style={field}>
            ID (lowercase letters, digits and dashes; saved with every session)
            <input
              value={materialId}
              onChange={(e) => {
                setMaterialId(e.target.value);
                setIdEdited(true);
              }}
              placeholder="lecture-3-memory"
              disabled={!token}
              style={input}
            />
          </label>
          <label style={field}>
            PDF file (up to 50 MB, 500 pages)
            <input
              key={fileInputKey}
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              disabled={!token}
            />
          </label>
          <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input
              type="checkbox"
              checked={replace}
              onChange={() => setReplace((r) => !r)}
              disabled={!token}
            />
            Replace the material if this ID already exists
          </label>
          <div>
            <button type="submit" disabled={!token || uploading}>
              {uploading ? "Uploading and reading pages…" : "Upload"}
            </button>
          </div>
        </form>
        {uploadMessage && (
          <p
            style={{
              margin: 0,
              color: uploadMessage.error ? "#b00020" : "#1b5e20",
            }}
          >
            {uploadMessage.text}
          </p>
        )}
      </section>

      {/* 3. What is stored */}
      <section style={section}>
        <h2 style={{ margin: 0, fontSize: 18 }}>3. Stored materials</h2>
        {!token && (
          <p style={{ margin: 0 }}>Enter the admin token to see them.</p>
        )}
        {token && materials === null && !listError && (
          <p style={{ margin: 0 }}>Loading…</p>
        )}
        {materials?.length === 0 && (
          <p style={{ margin: 0 }}>Nothing uploaded yet.</p>
        )}
        {materials?.map((m) => (
          <article
            key={m.materialId}
            style={{
              borderTop: "1px solid #eee",
              paddingTop: 12,
              display: "grid",
              gap: 6,
            }}
          >
            <strong>{m.title}</strong>
            <span style={{ fontSize: 14, color: "#555" }}>
              ID <code>{m.materialId}</code> · {m.pageCount} pages ·{" "}
              {formatSize(m.sizeBytes)} · updated{" "}
              {m.updatedAt ? new Date(m.updatedAt).toLocaleString() : "–"} ·{" "}
              <a
                href={`/api/materials/${m.materialId}/file`}
                target="_blank"
                rel="noreferrer"
              >
                open PDF
              </a>
            </span>
            <details>
              <summary>Text found on each page</summary>
              <p style={{ fontSize: 13, color: "#555" }}>
                This text is used later to compare the notes with the lecture. A
                page with no text is probably a scanned image.
              </p>
              <ol style={{ display: "grid", gap: 8, paddingLeft: 20 }}>
                {(m.pages ?? []).map((p) => (
                  <li
                    key={p.page}
                    style={{ fontSize: 13, whiteSpace: "pre-wrap" }}
                  >
                    {p.text ? (
                      p.text.length > 400 ? (
                        `${p.text.slice(0, 400)}…`
                      ) : (
                        p.text
                      )
                    ) : (
                      <em>(no text found)</em>
                    )}
                  </li>
                ))}
              </ol>
            </details>
          </article>
        ))}
      </section>
    </div>
  );
}
