"use client";

// components/study/KnowledgeTest.js
// The lecture's knowledge test: the same questions before reading (pre) and after it (post), so
// the data shows what each participant learned. Only for lectures that have a test (Researcher
// tools → Lectures → Knowledge test).
//
//   pre   right after the session starts, with the lecture hidden
//   post  after the questions at the end, before the session ends; the lecture stays closed
//
// The server scores the answers (the right answers never come to the browser) and saves the
// result with the session; it is also recorded as a "quiz" event (label pre, post, pre_skipped
// or post_skipped) with the score, the number of questions, the "I don't know" answers and
// every answer (see lib/eventSchema.js). A participant can skip the test.

import { useCallback, useEffect, useRef, useState } from "react";
import { useLogger } from "./LoggerProvider.js";
import { QuestionList, firstMissing } from "./Questionnaires.js";
import "./knowledgetest.css";

const DONT_KNOW = "dk";
const RETRIES = 2;
const RETRY_MS = 1500;

/**
 * Does this session have a test, and which parts are done? (session null: no test)
 * @returns { status: "loading" | "ready" | "none", quiz, done: { pre, post }, markDone(phase) }
 */
export function useKnowledgeTest(session) {
  const { log } = useLogger();
  const sessionId = session?.sessionId;
  const [state, setState] = useState({
    status: "loading",
    quiz: null,
    done: { pre: false, post: false },
  });

  useEffect(() => {
    if (!sessionId) {
      setState({
        status: "none",
        quiz: null,
        done: { pre: false, post: false },
      });
      return;
    }
    let cancelled = false;
    let timer = null;
    setState({
      status: "loading",
      quiz: null,
      done: { pre: false, post: false },
    });

    const load = async (attempt) => {
      try {
        const res = await fetch(
          `/api/quiz?sessionId=${encodeURIComponent(sessionId)}`,
        );
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || !data.ok)
          throw new Error((data.errors ?? [`error ${res.status}`]).join(" "));
        setState(
          data.quiz
            ? { status: "ready", quiz: data.quiz, done: data.done }
            : { status: "none", quiz: null, done: { pre: false, post: false } },
        );
      } catch (err) {
        if (cancelled) return;
        if (attempt < RETRIES) {
          timer = setTimeout(() => load(attempt + 1), RETRY_MS);
          return;
        }
        console.warn(`[knowledge test] could not load it: ${err.message}`);
        log("marker", { target: "page", label: "quiz_unavailable" });
        setState({
          status: "none",
          quiz: null,
          done: { pre: false, post: false },
        });
      }
    };
    load(0);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [sessionId, log]);

  const markDone = useCallback(
    (phase) => setState((s) => ({ ...s, done: { ...s.done, [phase]: true } })),
    [],
  );
  return { ...state, markDone };
}

const TEXT = {
  pre: {
    step: "Before you start",
    title: "A short quiz on the topic",
    intro: (n) =>
      `${n} questions about the lecture you are going to read. Most people don't know many of the answers yet, and that's fine. ` +
      `If you don't know an answer, choose "I don't know" rather than guessing. The lecture opens after this.`,
    submit: "Submit and start reading",
  },
  post: {
    step: "End of the session",
    title: "The same quiz again",
    intro: (n) =>
      `The same ${n} questions, now that you have read the lecture. The lecture stays closed. ` +
      `If you don't know an answer, choose "I don't know" rather than guessing.`,
    submit: "Submit and end session",
  },
};

// The test as a dialog. onDone(phase) once the answers (or the skip) are saved.
export function KnowledgeTest({ phase, quiz, onDone }) {
  const { session, log } = useLogger();
  const [answers, setAnswers] = useState({});
  const [missing, setMissing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [confirmSkip, setConfirmSkip] = useState(false);
  const shownAt = useRef(0);
  const markedShown = useRef(false); // once, also when React runs this twice while developing
  const text = TEXT[phase];

  useEffect(() => {
    if (markedShown.current) return;
    markedShown.current = true;
    shownAt.current = performance.now();
    log("marker", { target: "page", label: `quiz_${phase}_shown` });
  }, [phase, log]);

  const questions = quiz.questions.map((q) => ({
    key: String(q.number),
    text: q.text,
    stacked: true,
    options: [
      ...q.options.map((option, i) => ({ value: i, label: option })),
      { value: DONT_KNOW, label: "I don't know", muted: true },
    ],
  }));

  async function send(skipped) {
    if (!skipped) {
      const gap = firstMissing(questions, answers);
      if (gap) {
        setMissing(gap.key);
        document
          .getElementById(`quiz-${gap.key}`)
          ?.scrollIntoView({ block: "center", behavior: "smooth" });
        return;
      }
    }
    setBusy(true);
    setError(null);
    const ms = Math.round(performance.now() - shownAt.current);
    try {
      const res = await fetch("/api/quiz", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: session.sessionId,
          phase,
          version: quiz.version,
          ...(skipped ? { skipped: true } : { answers }),
          ms,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(
          (
            data.errors ?? [
              `The answers could not be saved (error ${res.status}).`,
            ]
          ).join(" "),
        );
      }
      const r = data.result;
      const base = {
        target: "page",
        quizVersion: r.version,
        total: r.total,
        responseMs: r.ms ?? ms,
      };
      if (r.skipped) log("quiz", { ...base, label: `${phase}_skipped` });
      else
        log("quiz", {
          ...base,
          label: phase,
          score: r.score,
          dontKnow: r.dontKnow,
          quizAnswers: r.answers,
        });
      onDone(phase);
    } catch (err) {
      setError(`${err.message} Please try again.`);
      setBusy(false);
    }
  }

  return (
    <div className="dialogBackdrop quizBackdrop">
      <div
        className="setupDialog quizDialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="quiz-title"
      >
        <div className="setupDialogHeading">
          <div>
            <span className="modalStep">{text.step}</span>
            <h1 id="quiz-title">{text.title}</h1>
          </div>
        </div>
        <div className="startForm">
          <div className="introBlock">
            <p>{text.intro(questions.length)}</p>
          </div>
          <QuestionList
            questions={questions}
            answers={answers}
            onChange={(next) => {
              setAnswers(next);
              setMissing(null);
            }}
            idPrefix="quiz"
            missing={missing}
          />
          {missing && (
            <p className="errorLine" role="alert">
              Please answer every question. &quot;I don&apos;t know&quot; is an
              answer too.
            </p>
          )}
          {error && (
            <p className="errorLine" role="alert">
              {error}
            </p>
          )}
          <div className="formActions">
            <button
              type="button"
              className="button primary startButton"
              onClick={() => send(false)}
              disabled={busy}
            >
              {busy ? "Saving…" : text.submit}
            </button>
            {!confirmSkip ? (
              <button
                type="button"
                className="skipQuestions"
                onClick={() => setConfirmSkip(true)}
                disabled={busy}
              >
                Skip the quiz
              </button>
            ) : (
              <span className="skipConfirm">
                Skip it?
                <button
                  type="button"
                  className="button ghost small"
                  onClick={() => send(true)}
                  disabled={busy}
                >
                  Yes, skip
                </button>
                <button
                  type="button"
                  className="button ghost small"
                  onClick={() => setConfirmSkip(false)}
                  disabled={busy}
                >
                  No
                </button>
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
