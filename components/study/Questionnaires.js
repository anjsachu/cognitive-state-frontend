"use client";

// components/study/Questionnaires.js
// The participant's answers about themselves, for the dataset:
//   - "About you" at the start (step 2 of "Set up the session"): things that change how someone
//     types, reads and looks, so a model can take them into account.
//   - A few questions at the end, after "Yes, end session".
// QuestionList also shows the knowledge test (KnowledgeTest.js).
// Both are recorded as one "questionnaire" event (label background or end) with one field per
// question (see lib/eventSchema.js). Skipping the end questions records label end_skipped.

import { useState } from "react";
import { cx } from "./ui.js";
import "./questionnaires.css";

const PREFER_NOT = { value: "prefer_not", label: "Prefer not to say" };

// A scale from 1 to n, with words at both ends
function scale(n, low, high) {
  return {
    options: Array.from({ length: n }, (_, i) => ({
      value: i + 1,
      label: String(i + 1),
    })),
    ends: [low, high],
  };
}

export const BACKGROUND_QUESTIONS = [
  {
    key: "ageRange",
    text: "How old are you?",
    options: [
      { value: "18-24", label: "18–24" },
      { value: "25-34", label: "25–34" },
      { value: "35-44", label: "35–44" },
      { value: "45+", label: "45 or older" },
      PREFER_NOT,
    ],
  },
  {
    key: "gender",
    text: "Gender",
    options: [
      { value: "woman", label: "Woman" },
      { value: "man", label: "Man" },
      { value: "other", label: "Non-binary or another gender" },
      PREFER_NOT,
    ],
  },
  {
    key: "lectureInFirstLanguage",
    text: "Is the lecture in your first language?",
    options: [
      { value: true, label: "Yes" },
      { value: false, label: "No" },
    ],
  },
  {
    key: "typingStyle",
    text: "How do you usually type?",
    options: [
      { value: "touch", label: "Without looking at the keys" },
      { value: "sometimes_look", label: "Looking at the keys sometimes" },
      { value: "look", label: "Looking at the keys most of the time" },
    ],
  },
  {
    key: "typingHours",
    text: "How many hours a day do you usually type on a computer?",
    options: [
      { value: "<1", label: "Less than 1" },
      { value: "1-3", label: "1–3" },
      { value: "3-6", label: "3–6" },
      { value: "6+", label: "More than 6" },
    ],
  },
  {
    key: "priorKnowledge",
    text: "How much did you know about this lecture's topic before today?",
    ...scale(5, "Nothing", "A lot"),
  },
  {
    key: "interest",
    text: "How interested are you in this topic?",
    ...scale(5, "Not at all", "Very"),
  },
  {
    key: "sleepHours",
    text: "How many hours did you sleep last night?",
    options: [
      { value: "<5", label: "Less than 5" },
      { value: "5-6", label: "5–6" },
      { value: "7-8", label: "7–8" },
      { value: "8+", label: "More than 8" },
    ],
  },
  {
    key: "glasses",
    text: "Are you wearing glasses right now?",
    options: [
      { value: true, label: "Yes" },
      { value: false, label: "No" },
    ],
  },
];

export const END_QUESTIONS = [
  {
    key: "difficulty",
    text: "How difficult was the lecture?",
    ...scale(7, "Very easy", "Very difficult"),
  },
  {
    key: "effort",
    text: "How much mental effort did understanding it take?",
    ...scale(9, "Very, very low", "Very, very high"),
  },
  {
    key: "sleepiness",
    text: "Overall, how sleepy were you during the session?",
    ...scale(9, "Extremely alert", "Extremely sleepy"),
  },
  {
    key: "disturbed",
    text: "How much did the check-in cards disturb your reading?",
    ...scale(5, "Not at all", "Very much"),
  },
  {
    key: "interrupted",
    text: "Was the session interrupted (a break, someone came in, a technical problem)?",
    options: [
      { value: true, label: "Yes" },
      { value: false, label: "No" },
    ],
  },
];

export function isComplete(questions, answers) {
  return questions.every((q) => answers[q.key] !== undefined);
}

export function firstMissing(questions, answers) {
  return questions.find((q) => answers[q.key] === undefined) ?? null;
}

// The questions, each as a row of choices (stacked: one below the other, for longer answers;
// an option with muted: true is shown quieter, e.g. "I don't know"). answers: { key: value }
export function QuestionList({
  questions,
  answers,
  onChange,
  idPrefix,
  missing = null,
}) {
  return (
    <div className="questionList">
      {questions.map((q, i) => {
        const id = `${idPrefix}-${q.key}`;
        return (
          <fieldset
            key={q.key}
            className={cx("question", missing === q.key && "missing")}
            id={id}
          >
            <legend>
              <span className="questionNumber">{i + 1}</span>
              {q.text}
            </legend>
            <div
              className={cx(
                "choices",
                q.ends && "scaleChoices",
                q.stacked && "stackedChoices",
              )}
            >
              {q.options.map((option) => {
                const chosen = answers[q.key] === option.value;
                return (
                  <label
                    key={String(option.value)}
                    className={cx(
                      "choice",
                      chosen && "selected",
                      option.muted && "mutedChoice",
                    )}
                  >
                    <input
                      type="radio"
                      name={id}
                      checked={chosen}
                      onChange={() =>
                        onChange({ ...answers, [q.key]: option.value })
                      }
                      aria-label={q.ends ? describeStep(q, option) : undefined}
                    />
                    {option.label}
                  </label>
                );
              })}
            </div>
            {q.ends && (
              <div className="scaleEnds" aria-hidden="true">
                <span>{q.ends[0]}</span>
                <span>{q.ends[1]}</span>
              </div>
            )}
          </fieldset>
        );
      })}
    </div>
  );
}

function describeStep(q, option) {
  const last = q.options[q.options.length - 1].value;
  if (option.value === 1) return `1, ${q.ends[0].toLowerCase()}`;
  if (option.value === last) return `${last}, ${q.ends[1].toLowerCase()}`;
  return String(option.value);
}

// After "Yes, end session": a few questions, then the session ends (or the knowledge test follows:
// quizNext). onFinish(answers) with the answers, or onFinish(null) when skipped; onBack returns
// to the lecture.
export function EndQuestions({ onFinish, onBack, quizNext = false }) {
  const [answers, setAnswers] = useState({});
  const [missing, setMissing] = useState(null);
  const [busy, setBusy] = useState(false);

  function finish() {
    const gap = firstMissing(END_QUESTIONS, answers);
    if (gap) {
      setMissing(gap.key);
      document
        .getElementById(`end-${gap.key}`)
        ?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    setBusy(true);
    onFinish(answers);
  }

  return (
    <div className="dialogBackdrop mandatoryBackdrop">
      <div
        className="setupDialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="end-title"
      >
        <div className="setupDialogHeading">
          <div>
            <span className="modalStep">End of the session</span>
            <h1 id="end-title">A few last questions</h1>
          </div>
        </div>
        <div className="startForm">
          <div className="introBlock">
            <p>
              About the session you just did. This takes about a minute.
              {quizNext && " Then a short quiz, and the session ends."}
            </p>
          </div>
          <QuestionList
            questions={END_QUESTIONS}
            answers={answers}
            onChange={(next) => {
              setAnswers(next);
              setMissing(null);
            }}
            idPrefix="end"
            missing={missing}
          />
          {missing && (
            <p className="errorLine" role="alert">
              Please answer every question.
            </p>
          )}
          <div className="formActions">
            <button
              type="button"
              className="button primary startButton"
              onClick={finish}
              disabled={busy}
            >
              {busy
                ? quizNext
                  ? "Saving…"
                  : "Ending…"
                : quizNext
                  ? "Continue to the quiz"
                  : "Finish and end session"}
            </button>
            <button
              type="button"
              className="button ghost"
              onClick={onBack}
              disabled={busy}
            >
              Back to the lecture
            </button>
            <button
              type="button"
              className="skipQuestions"
              onClick={() => {
                setBusy(true);
                onFinish(null);
              }}
              disabled={busy}
            >
              {quizNext ? "Skip to the quiz" : "Skip and end"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
