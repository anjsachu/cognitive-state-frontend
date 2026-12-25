"use client";

// components/study/tools/SettingsTab.js
// What participants see: the AI box, the testing strip, the check-ins and "I'm stuck";
// whether the AI checks the notes against the lecture; the micro-lessons (including where
// their triggers come from: the text only, or the camera when it is on); and the short breaks.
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
  "lessonSource",
  "milestoneMinutes",
  "breaks",
  "breakMinutes",
  "breakSeconds",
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
    const milestoneMinutes = wholeNumber(form.milestoneMinutes, 0, 30);
    if (milestoneMinutes === null) {
      return setMessage({
        error: true,
        text: "Milestones: enter a whole number of minutes from 0 to 30.",
      });
    }
    const breakMinutes = wholeNumber(form.breakMinutes, 0, 60);
    if (breakMinutes === null) {
      return setMessage({
        error: true,
        text: "Breaks: enter a whole number of minutes from 0 to 60.",
      });
    }
    const breakSeconds = wholeNumber(form.breakSeconds, 30, 300);
    if (breakSeconds === null) {
      return setMessage({
        error: true,
        text: "Breaks: enter a break length from 30 to 300 seconds.",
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
          lessonSource: form.lessonSource,
          milestoneMinutes,
          breaks: form.breaks,
          breakMinutes,
          breakSeconds,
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
              boredom or skimming) or reaches a milestone (a section read), a
              short check question, flashcard or simpler explanation about the
              section can appear. Some of these moments are held back by chance,
              so you can compare later whether the lessons help. &quot;I&apos;m
              stuck&quot; always gets a lesson. This needs a content map of the
              lecture.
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
        <Field
          label="Lesson triggers from"
          help={`Where "confused" and "bored or switched off" come from. Text only: the AI's reading of the questions to the AI box, so every session gets lessons the same way; the camera's estimates are still recorded. Camera when on: the camera decides while it is on, the text otherwise. "I'm stuck", wrong notes and skimming work the same with both.`}
        >
          <select
            style={{ maxWidth: 260 }}
            disabled={!form.lessons}
            value={form.lessonSource}
            onChange={(e) => set("lessonSource")(e.target.value)}
          >
            <option value="text">Text only</option>
            <option value="camera">Camera when on</option>
          </select>
        </Field>
        <Field
          label="A milestone after … minutes without a lesson moment"
          help={`Milestones come from reading progress, not from a state: when a participant moves on from a section they have read, or after this many minutes without any lesson moment while they are active. They are held back by chance like the others. 0 = only after a section was read.`}
        >
          <input
            type="number"
            min="0"
            max="30"
            step="1"
            inputMode="numeric"
            style={{ maxWidth: 140 }}
            disabled={!form.lessons}
            value={form.milestoneMinutes}
            onChange={(e) =>
              set("milestoneMinutes")(
                e.target.value === "" ? "" : Number(e.target.value),
              )
            }
          />
        </Field>
      </div>

      <div className="subsection">
        <div className="contentHeading">
          <div>
            <h2>Short breaks</h2>
            <p>
              When a participant seems tired (back after more than two minutes
              without any input, or, with &quot;camera when on&quot;, the camera
              says low vigilant or drowsy), a card suggests a short break.
              During the break the lecture is covered and its reading time
              stops. Never in the first 10 minutes, at most one every 15
              minutes, held back by chance like the lessons. About 2 minutes
              after each break moment, shown or held back, a check-in comes, so
              you can compare the state before and after.
            </p>
          </div>
        </div>
        <Check checked={form.breaks} onChange={set("breaks")}>
          Offer short breaks
          <small>
            Each moment, whether the break was shown or held back, taken or
            skipped, and how long it lasted is recorded.
          </small>
        </Check>
        <Field
          label="Also a break after … minutes without one"
          help="Like the Pomodoro technique, the same for everyone, for comparison. 0 = only when the participant seems tired."
        >
          <input
            type="number"
            min="0"
            max="60"
            step="1"
            inputMode="numeric"
            style={{ maxWidth: 140 }}
            disabled={!form.breaks}
            value={form.breakMinutes}
            onChange={(e) =>
              set("breakMinutes")(
                e.target.value === "" ? "" : Number(e.target.value),
              )
            }
          />
        </Field>
        <Field
          label="A break lasts … seconds"
          help={`From 30 to 300. Participants can end it early with "I'm back".`}
        >
          <input
            type="number"
            min="30"
            max="300"
            step="10"
            inputMode="numeric"
            style={{ maxWidth: 140 }}
            disabled={!form.breaks}
            value={form.breakSeconds}
            onChange={(e) =>
              set("breakSeconds")(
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
