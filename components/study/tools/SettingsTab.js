"use client";

// components/study/tools/SettingsTab.js
// What participants see: the AI box, the testing strip, the check-ins and "I'm stuck".
// Changes apply to sessions started after saving.

import { useEffect, useState } from "react";
import { Check, Field, Icon } from "../ui.js";

const KEYS = [
  "showAiBox",
  "showTestTools",
  "checkInMinutes",
  "showStuckButton",
];

export default function SettingsTab({ api, settings, onSaved }) {
  const [form, setForm] = useState(settings);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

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

    const minutes = Number(form.checkInMinutes);
    if (
      form.checkInMinutes === "" ||
      !Number.isInteger(minutes) ||
      minutes < 0 ||
      minutes > 30
    ) {
      return setMessage({
        error: true,
        text: "Check-ins: enter a whole number of minutes from 0 to 30.",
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
        <small>
          The AI is still the test version and replies with a fixed answer. Each
          session records whether the box was shown.
        </small>
      </Check>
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
              A small card asks how the participant feels and how much mental
              effort the lecture takes. Their answers are the labels the models
              learn from.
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
