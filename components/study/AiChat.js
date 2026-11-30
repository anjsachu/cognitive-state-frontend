"use client";

// components/study/AiChat.js
// The "Ask the AI" box. Records:
// - typing in the question box, exactly like the notes (target "ai"), see lib/client/typingLogger.js
// - each question sent (ai_question) and each answer shown (ai_answer_shown, with the wait in ms)
// - selecting and copying from the conversation, so a paste into the notes shows pasteSource "ai"
// Question and answer texts are stored only with text consent.
// The conversation is kept in this browser tab, so a reload doesn't lose it.

import { useEffect, useRef, useState } from "react";
import { useLogger } from "./LoggerProvider.js";
import { attachTypingLogger } from "../../lib/client/typingLogger.js";
import { getCurrentPage, withPage } from "../../lib/client/position.js";

const MAX_QUESTION_LENGTH = 2000;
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

const bubble = {
  you: { alignSelf: "flex-end", background: "#e3efff" },
  ai: { alignSelf: "flex-start", background: "#fff", border: "1px solid #ddd" },
  error: { alignSelf: "flex-start", background: "#fdecea", color: "#b00020" },
};

export default function AiChat({ height = 260 }) {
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

    const fields = withPage({ ...BASE, chatId, docLen: question.length });
    if (storeText) fields.text = question;
    log("ai_question", fields);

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
    <section
      data-log-target="ai"
      style={{
        display: "flex",
        flexDirection: "column",
        height,
        minHeight: 0,
        border: "1px solid #ccc",
        borderRadius: 8,
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "6px 10px",
          borderBottom: "1px solid #ddd",
          fontSize: 14,
        }}
      >
        <strong>Ask the AI</strong>{" "}
        <span style={{ color: "#666" }}>
          (test mode: answers are not real yet)
        </span>
      </div>

      <div
        ref={listRef}
        aria-live="polite"
        style={{
          flex: 1,
          minHeight: 0,
          overflow: "auto",
          padding: 10,
          display: "flex",
          flexDirection: "column",
          gap: 8,
          background: "#fafafa",
          fontSize: 14,
        }}
      >
        {messages.length === 0 && (
          <p style={{ color: "#666", margin: 0 }}>
            Stuck on something in the lecture? Ask a question here.
          </p>
        )}
        {messages.map((m) => (
          <div
            key={m.id}
            data-role={m.role}
            style={{
              ...bubble[m.role],
              maxWidth: "85%",
              padding: "6px 10px",
              borderRadius: 8,
              whiteSpace: "pre-wrap",
            }}
          >
            {m.text}
          </div>
        ))}
        {waiting && (
          <p style={{ color: "#666", margin: 0 }}>The AI is thinking…</p>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        style={{
          display: "flex",
          gap: 8,
          padding: 8,
          borderTop: "1px solid #ddd",
        }}
      >
        <textarea
          ref={boxRef}
          rows={2}
          maxLength={MAX_QUESTION_LENGTH}
          placeholder="Type a question… (Enter to send, Shift+Enter for a new line)"
          aria-label="Question for the AI"
          onKeyDown={onKeyDown}
          onChange={(e) => setHasText(e.target.value.trim().length > 0)}
          style={{
            flex: 1,
            padding: 8,
            fontSize: 14,
            resize: "none",
            fontFamily: "inherit",
          }}
        />
        <button
          type="submit"
          disabled={!hasText || waiting}
          style={{ padding: "0 14px", cursor: "pointer" }}
        >
          Send
        </button>
      </form>
    </section>
  );
}
