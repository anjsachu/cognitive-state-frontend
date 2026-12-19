"use client";

// components/study/LoggerProvider.js
// Makes the logger available to every component of the study page.
//
//   const { ready, session, lastEnd, log, begin, end, registerBeforeEnd, onEvent } = useLogger();
//   log("marker", { target: "page", label: "block_start" });
//
//   registerBeforeEnd(fn) runs fn just before a session ends (e.g. a last snapshot of the notes).
//   It returns a function that removes fn again.
//
//   onEvent(fn) calls fn(event) for every event logged through log() (e.g. to follow activity
//   live). It returns a function that removes fn again.
//
//   const status = useLoggerStatus(); // counts for a status display, updates every second

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { EventLogger } from "../../lib/client/EventLogger.js";
import {
  startSession,
  getActiveSession,
  clearActiveSession,
} from "../../lib/client/session.js";

const LoggerContext = createContext(null);
const LoggerStatusContext = createContext(null);

export function LoggerProvider({ children }) {
  const [ready, setReady] = useState(false); // false until we checked for a session to resume
  const [session, setSession] = useState(null);
  const [status, setStatus] = useState(null);
  const [lastEnd, setLastEnd] = useState(null); // result of the last "end session"
  const loggerRef = useRef(null);
  const beforeEndRef = useRef(new Set());
  const listenersRef = useRef(new Set());

  // Connects a logger to a session: a new one, or the same one after a page reload
  const attach = useCallback((active, isNew) => {
    const logger = new EventLogger({
      sessionId: active.sessionId,
      startEpochMs: active.startEpochMs,
      onStatus: setStatus,
    });
    loggerRef.current = logger;
    logger.start();
    logger.log("marker", {
      target: "page",
      label: isNew ? "session_start" : "page_reloaded",
    });
    setSession(active);
  }, []);

  useEffect(() => {
    const active = getActiveSession();
    EventLogger.sendLeftovers({ exceptSessionId: active?.sessionId ?? null });
    if (active) attach(active, false);
    setReady(true);

    return () => {
      loggerRef.current?.detach();
      loggerRef.current = null;
    };
  }, [attach]);

  const begin = useCallback(
    async (form) => {
      const active = await startSession(form);
      setLastEnd(null);
      attach(active, true);
      return active;
    },
    [attach],
  );

  const registerBeforeEnd = useCallback((fn) => {
    beforeEndRef.current.add(fn);
    return () => beforeEndRef.current.delete(fn);
  }, []);

  const end = useCallback(async (reason = "completed") => {
    const logger = loggerRef.current;
    if (!logger) return null;
    for (const fn of beforeEndRef.current) {
      try {
        fn();
      } catch (err) {
        console.error("[logger] before-end step failed:", err);
      }
    }
    const result = await logger.stop(reason);
    loggerRef.current = null;
    clearActiveSession();
    setLastEnd(result);
    setSession(null);
    return result;
  }, []);

  const log = useCallback((type, fields, timeStamp) => {
    const event = loggerRef.current?.log(type, fields, timeStamp) ?? null;
    if (event) {
      for (const fn of listenersRef.current) {
        try {
          fn(event);
        } catch (err) {
          console.error("[logger] event listener failed:", err);
        }
      }
    }
    return event;
  }, []);

  const onEvent = useCallback((fn) => {
    listenersRef.current.add(fn);
    return () => listenersRef.current.delete(fn);
  }, []);

  // Kept separate from the status, so components that only log don't re-render every second
  const value = useMemo(
    () => ({
      ready,
      session,
      lastEnd,
      begin,
      end,
      log,
      registerBeforeEnd,
      onEvent,
    }),
    [ready, session, lastEnd, begin, end, log, registerBeforeEnd, onEvent],
  );

  return (
    <LoggerContext.Provider value={value}>
      <LoggerStatusContext.Provider value={status}>
        {children}
      </LoggerStatusContext.Provider>
    </LoggerContext.Provider>
  );
}

export function useLogger() {
  const value = useContext(LoggerContext);
  if (!value)
    throw new Error("useLogger() must be used inside <LoggerProvider>");
  return value;
}

export function useLoggerStatus() {
  return useContext(LoggerStatusContext);
}
