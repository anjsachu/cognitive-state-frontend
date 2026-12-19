"use client";

// components/study/AiChat.js
// The "Ask the AI" box. Records:
// - typing in the question box, exactly like the notes (target "ai"), see lib/client/typingLogger.js
// - each question sent (ai_question) and each answer shown (ai_answer_shown, with the wait in ms)
// - selecting and copying from the conversation, so a paste into the notes shows pasteSource "ai"
// Question and answer texts are stored only with text consent.
// The conversation is kept in this browser tab, so a reload doesn't lose it.
// The last few questions and answers go with each new question, so the AI can follow up
// ("and the second one?"). Which AI answers is set up in lib/ai.js and .env.local.
// Each question is also labelled by the AI (engaged, bored, confused, frustrated, emotion; see
// lib/questionLabel.js): the labels go to the live state as "text" predictions (LiveState.js).

import { useEffect, useRef, useState } from "react";
import { useLogger } from "./LoggerProvider.js";
import { attachTypingLogger } from "../../lib/client/typingLogger.js";
import { getCurrentPage, withPage } from "../../lib/client/position.js";
import { sendPrediction } from "./ModelStates.js";
import { Icon, cx } from "./ui.js";
import labelSpec from "../../lib/labels.json";

const MAX_QUESTION_LENGTH = 2000;
const HISTORY_MESSAGES = 6; // the last 3 questions and answers
const BASE = { target: "ai" };
const chatKey = (sessionId) => `studylog:ai:${sessionId}`;

// A short id that pairs a question with its answer
function newChatId() {
  return (
    globalThis.crypto?.randomUUID?.().slice(0, 8) ??
    Math.random().toString(36).slice(2, 10)
  );
}

function loadMessages(sessionId) {
  try {
    return JSON.parse(sessionStorage.getItem(chatKey(sessionId)) ?? "[]");
  } catch {
    return [];
  }
}

const BUBBLE = { you: "student", ai: "ai", error: "error" };
const STATES = Object.keys(labelSpec.states).filter(
  (name) => labelSpec.states[name].fromLevel,
);
const LEVELS = labelSpec.levels.values; // the AI gives 0-3: very_low, low, high, very_high

// Asks for the AI's labels of a question and passes them on as "text" predictions.
// Runs alongside the answer; if it fails there is simply no label for this question.
function labelForLiveState({ sessionId, question, previous, chatId }) {
  fetch("/api/ai/label", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sessionId, question, previous }),
  })
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (!data?.ok || !data.labels) return;
      for (const state of STATES) {
        const level = data.labels[state];
        if (Number.isInteger(level)) {
          sendPrediction({
            source: "text",
            model: state,
            label: LEVELS[level],
            modelVersion: data.model,
            chatId,
          });
        }
      }
      if (data.labels.emotion) {
        sendPrediction({
          source: "text",
          model: "emotion",
          label: data.labels.emotion,
          modelVersion: data.model,
          chatId,
        });
      }
    })
    .catch(() => {});
}

export default function AiChat() {
  const { session, log, registerBeforeEnd } = useLogger();
  const boxRef = useRef(null);
  const listRef = useRef(null);
  const typingRef = useRef(null);
  const answerToLog = useRef(null); // logged once the answer is on screen
  const ended = useRef(false);

  const [messages, setMessages] = useState(() =>
    session ? loadMessages(session.sessionId) : [],
  );
  const [waiting, setWaiting] = useState(false);
  const [hasText, setHasText] = useState(false);

  const storeText = session?.consent?.storeText === true;
  const testMode = session?.ui?.aiTestMode !== false; // no real AI set up on the server

  // ----- typing in the question box -----
  useEffect(() => {
    if (!session) return;
    ended.current = false;
    const typing = attachTypingLogger(boxRef.current, {
      target: "ai",
      log,
      storeText,
    });
    typingRef.current = typing;
    const unregisterEnd = registerBeforeEnd(() => {
      ended.current = true;
      try {
        sessionStorage.removeItem(chatKey(session.sessionId)); // don't leave the chat on a shared computer
      } catch {
        // nothing to remove
      }
    });
    return () => {
      typing.detach();
      typingRef.current = null;
      unregisterEnd();
    };
  }, [session, log, registerBeforeEnd, storeText]);

  // ----- selecting and copying in the conversation -----
  useEffect(() => {
    const list = listRef.current;
    const onMouseUp = (e) => {
      const selected = document.getSelection()?.toString() ?? "";
      if (selected.trim())
        log("selection", { ...BASE, selLen: selected.length }, e.timeStamp);
    };
    const onCopy = (e) => {
      const selected = document.getSelection()?.toString() ?? "";
      log("copy", { ...BASE, selLen: selected.length }, e.timeStamp);
    };
    list.addEventListener("mouseup", onMouseUp);
    list.addEventListener("copy", onCopy);
    return () => {
      list.removeEventListener("mouseup", onMouseUp);
      list.removeEventListener("copy", onCopy);
    };
  }, [log]);

  // ----- after each change: keep the chat in this tab, log a new answer, scroll down -----
  useEffect(() => {
    if (session && !ended.current) {
      try {
        sessionStorage.setItem(
          chatKey(session.sessionId),
          JSON.stringify(messages),
        );
      } catch {
        // storage full or blocked: the chat is still on screen
      }
    }

    const shown = answerToLog.current;
    if (shown) {
      answerToLog.current = null;
      const fields = withPage({
        ...BASE,
        chatId: shown.chatId,
        docLen: shown.answer.length,
        responseMs: Math.round(performance.now() - shown.sentAt),
        label: shown.model,
      });
      if (storeText) fields.text = shown.answer;
      log("ai_answer_shown", fields);
    }

    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, session, log, storeText]);

  async function send() {
    const box = boxRef.current;
    const question = box.value.trim();
    if (!question || waiting || !session) return;

    const chatId = newChatId();
    const sentAt = performance.now();
    const history = messages
      .filter((m) => m.role === "you" || m.role === "ai")
      .slice(-HISTORY_MESSAGES)
      .map((m) => ({ role: m.role, text: m.text }));

    const fields = withPage({ ...BASE, chatId, docLen: question.length });
    if (storeText) fields.text = question;
    log("ai_question", fields);
    const previous =
      [...messages].reverse().find((m) => m.role === "you")?.text ?? null;
    labelForLiveState({
      sessionId: session.sessionId,
      question,
      previous,
      chatId,
    });

    // Empty the box. The page changed it (not the learner), so tell the typing logger.
    box.value = "";
    typingRef.current?.setText("");
    setHasText(false);
    setMessages((list) => [
      ...list,
      { id: `${chatId}-q`, role: "you", text: question },
    ]);
    setWaiting(true);

    try {
      const res = await fetch("/api/ai/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: session.sessionId,
          question,
          page: getCurrentPage(),
          history,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(
          (data.errors ?? [`The AI did not answer (error ${res.status})`]).join(
            " ",
          ),
        );
      }
      answerToLog.current = {
        chatId,
        sentAt,
        answer: data.answer,
        model: data.model,
      };
      setMessages((list) => [
        ...list,
        { id: `${chatId}-a`, role: "ai", text: data.answer },
      ]);
    } catch (err) {
      log("marker", { ...BASE, label: "ai_error", chatId });
      setMessages((list) => [
        ...list,
        { id: `${chatId}-e`, role: "error", text: err.message },
      ]);
    } finally {
      setWaiting(false);
    }
  }

  function onKeyDown(e) {
    // Enter sends, Shift+Enter starts a new line
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  }

  return (
    <section data-log-target="ai" className="aiPanel">
      <div className="panelTitle">
        <div>
          <span className="aiStar" aria-hidden="true">
            ✦
          </span>
          <h2>Ask the AI</h2>
        </div>
        {testMode && <span className="testMode">Test mode</span>}
      </div>
      <p className="modeNote">
        {testMode
          ? "(test mode: answers are not real yet)"
          : "Answers come from an AI and can be wrong."}
      </p>

      <div ref={listRef} aria-live="polite" className="chat">
        {messages.length === 0 && !waiting && (
          <div className="chatEmpty">
            <span className="aiStar" aria-hidden="true">
              ✦
            </span>
            <p>
              Stuck on something in the lecture?
              <br />
              Ask a question here.
            </p>
          </div>
        )}
        {messages.map((m) => (
          <div
            key={m.id}
            data-role={m.role}
            className={cx("bubble", BUBBLE[m.role])}
          >
            {m.text}
          </div>
        ))}
        {waiting && <p className="thinking">The AI is thinking…</p>}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="chatInput"
      >
        <textarea
          ref={boxRef}
          rows={2}
          maxLength={MAX_QUESTION_LENGTH}
          placeholder="Type a question… (Enter to send, Shift+Enter for a new line)"
          aria-label="Question for the AI"
          onKeyDown={onKeyDown}
          onChange={(e) => setHasText(e.target.value.trim().length > 0)}
        />
        <button
          type="submit"
          aria-label="Send question"
          disabled={!hasText || waiting}
        >
          <Icon name="send" />
        </button>
      </form>
    </section>
  );
}
