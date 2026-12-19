"use client";

// components/study/tools/SettingsTab.js
// What participants see: the AI box, the testing strip, the check-ins and "I'm stuck";
// whether the AI checks the notes against the lecture; and the micro-lessons.
// Changes apply to sessions started after saving.
// Also shows whether a real AI is set up (in .env.local), with a button to test it.

import { useEffect, useState } from "react";
import { Check, Field, Icon } from "../ui.js";

const KEYS = [
  "showAiBox",
  "showTestTools",
  "checkInMinutes",
  "showStuckButton",
  "checkNotes",
  "lessons",
  "lessonHoldBack",
  "lessonMinutes",
];

// A whole number from min to max, or null
function wholeNumber(value, min, max) {
  const n = Number(value);
  return value !== "" && Number.isInteger(n) && n >= min && n <= max ? n : null;
}

export default function SettingsTab({ api, settings, onSaved }) {
  const [form, setForm] = useState(settings);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [ai, setAi] = useState(null); // { connected, model }
  const [aiCheck, setAiCheck] = useState(null); // null | "checking" | { ok, text }

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  useEffect(() => {
    api
      .json("/api/admin/settings")
      .then((data) => setAi(data.ai ?? null))
      .catch(() => {});
  }, [api]);

  async function testAi() {
    setAiCheck("checking");
    try {
      const { model, ms } = await api.json("/api/admin/ai-check", {
        method: "POST",
      });
      setAiCheck({
        ok: true,
        text: `${model} answered in ${(ms / 1000).toFixed(1)} s.`,
      });
    } catch (err) {
      setAiCheck({ ok: false, text: err.message });
    }
  }

  if (!form) return <p className="resultLine">Loading…</p>;

  const changed = KEYS.some(
    (key) => String(form[key]) !== String(settings[key]),
  );

  const set = (key) => (value) => {
    setMessage(null);
    setForm((f) => ({ ...f, [key]: value }));
  };

  async function onSave(e) {
    e.preventDefault();
    setMessage(null);

    const minutes = wholeNumber(form.checkInMinutes, 0, 30);
    if (minutes === null) {
      return setMessage({
        error: true,
        text: "Check-ins: enter a whole number of minutes from 0 to 30.",
      });
    }
    const holdBack = wholeNumber(form.lessonHoldBack, 0, 100);
    if (holdBack === null) {
      return setMessage({
        error: true,
        text: "Micro-lessons: enter a whole per cent from 0 to 100 to hold back.",
      });
    }
    const lessonMinutes = wholeNumber(form.lessonMinutes, 1, 30);
    if (lessonMinutes === null) {
      return setMessage({
        error: true,
        text: "Micro-lessons: enter a whole number of minutes from 1 to 30.",
      });
    }

    setSaving(true);
    try {
      const data = await api.json("/api/admin/settings", {
        method: "PUT",
        body: {
          showAiBox: form.showAiBox,
          showTestTools: form.showTestTools,
          checkInMinutes: minutes,
          showStuckButton: form.showStuckButton,
          checkNotes: form.checkNotes,
          lessons: form.lessons,
          lessonHoldBack: holdBack,
          lessonMinutes,
        },
      });
      onSaved(data.settings);
      setMessage({
        error: false,
        text: "They apply to sessions started from now on.",
      });
    } catch (err) {
      setMessage({ error: true, text: err.message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={onSave}
      className="researchContent settingsContent"
      noValidate
    >
      <div className="contentHeading">
        <div>
          <h2>What participants see</h2>
          <p>
            These settings are stored with every session that starts after you
            save them.
          </p>
        </div>
      </div>
      {message && !message.error && (
        <div className="successMessage" role="status">
          <Icon name="check" />
          <span>
            <b>Settings saved.</b> {message.text}
          </span>
        </div>
      )}
      {message?.error && (
        <p className="errorLine" role="alert">
          {message.text}
        </p>
      )}
      <Check checked={form.showAiBox} onChange={set("showAiBox")}>
        Show the AI question box under the notes
        <small>Each session records whether the box was shown.</small>
      </Check>
      {ai &&
        (ai.connected ? (
          <div className="successMessage" role="status">
            <Icon name="check" />
            <span>
              <b>AI connected:</b> {ai.model}. It answers from the lecture text.{" "}
              <button
                type="button"
                className="tableLink"
                onClick={testAi}
                disabled={aiCheck === "checking"}
              >
                {aiCheck === "checking" ? "Asking the AI…" : "Test the AI"}
              </button>
              {aiCheck && aiCheck !== "checking" && (
                <span
                  className={aiCheck.ok ? undefined : "errorLine"}
                  style={{ display: "block", marginTop: 4 }}
                >
                  {aiCheck.text}
                </span>
              )}
            </span>
          </div>
        ) : (
          <div className="warningMessage" role="status">
            <Icon name="warning" />
            <span>
              <b>No AI set up yet,</b> so the box gives a fixed test answer. Add
              AI_BASE_URL, AI_API_KEY and AI_MODEL to .env.local, then restart
              npm run dev.
            </span>
          </div>
        ))}
      <Check checked={form.showTestTools} onChange={set("showTestTools")}>
        Show the testing strip on the study page
        <small>
          The session id, event counts and test buttons. Turn it off before real
          participants.
        </small>
      </Check>

      <div className="subsection">
        <div className="contentHeading">
          <div>
            <h2>Check-ins</h2>
            <p>
              A small card asks how sleepy the participant is and how engaged,
              bored, confused and frustrated they feel: the same states as the
              camera models. Their answers are the labels the models learn from.
            </p>
          </div>
        </div>
        <Field
          label="Ask the check-in questions every … minutes"
          help="A little earlier or later at random, so participants can't predict it. 0 = no check-ins."
        >
          <input
            type="number"
            min="0"
            max="30"
            step="1"
            inputMode="numeric"
            style={{ maxWidth: 140 }}
            value={form.checkInMinutes}
            onChange={(e) =>
              set("checkInMinutes")(
                e.target.value === "" ? "" : Number(e.target.value),
              )
            }
          />
        </Field>
        <Check checked={form.showStuckButton} onChange={set("showStuckButton")}>
          Show the &quot;I&apos;m stuck&quot; button in the top bar
          <small>
            Participants can press it whenever they feel stuck. Each press is
            recorded with the time and PDF page.
          </small>
        </Check>
      </div>

      <div className="subsection">
        <div className="contentHeading">
          <div>
            <h2>Notes check</h2>
            <p>
              While participants take notes, each note is matched to the section
              of the lecture it is about and checked for how much is copied word
              for word. This needs a content map of the lecture.
            </p>
          </div>
        </div>
        <Check checked={form.checkNotes} onChange={set("checkNotes")}>
          Let the AI check whether the notes are correct
          <small>
            Each new note goes to the AI service with the text of its section;
            the AI says correct, partly correct, wrong or unclear. Say so in the
            information sheet. Off: notes are still matched and checked for
            copying.
          </small>
        </Check>
      </div>

      <div className="subsection">
        <div className="contentHeading">
          <div>
            <h2>Micro-lessons</h2>
            <p>
              When a participant seems to need help (a wrong note, confusion,
              boredom or skimming), a short check question, flashcard or simpler
              explanation about the section they are on can appear. Some of
              these moments are held back by chance, so you can compare later
              whether the lessons help. &quot;I&apos;m stuck&quot; always gets a
              lesson. This needs a content map of the lecture.
            </p>
          </div>
        </div>
        <Check checked={form.lessons} onChange={set("lessons")}>
          Offer micro-lessons
          <small>
            Each moment, the lesson shown or held back and the
            participant&apos;s answer are recorded.
          </small>
        </Check>
        <Field
          label="Hold back … % of the moments"
          help="By chance, for comparison. 50 gives the fairest comparison; 100 only records the moments."
        >
          <input
            type="number"
            min="0"
            max="100"
            step="1"
            inputMode="numeric"
            style={{ maxWidth: 140 }}
            disabled={!form.lessons}
            value={form.lessonHoldBack}
            onChange={(e) =>
              set("lessonHoldBack")(
                e.target.value === "" ? "" : Number(e.target.value),
              )
            }
          />
        </Field>
        <Field
          label="At least … minutes between two moments"
          help={`Shown or held back, so both are spaced the same. "I'm stuck" doesn't wait.`}
        >
          <input
            type="number"
            min="1"
            max="30"
            step="1"
            inputMode="numeric"
            style={{ maxWidth: 140 }}
            disabled={!form.lessons}
            value={form.lessonMinutes}
            onChange={(e) =>
              set("lessonMinutes")(
                e.target.value === "" ? "" : Number(e.target.value),
              )
            }
          />
        </Field>
      </div>

      <button
        type="submit"
        className="button primary alignStart"
        disabled={saving || !changed}
      >
        {saving ? "Saving…" : "Save settings"}
      </button>
    </form>
  );
}
