// lib/client/session.js
// Starting a session from the browser, and remembering it across page reloads.

import { nowEpochMs, measureTimerResolution } from "./clock.js";

export const APP_VERSION = "0.4.0";

// sessionStorage belongs to one browser tab: a reload keeps it, closing the tab clears it
const ACTIVE_KEY = "studylog:activeSession";

export function describeDevice(keyboardType) {
  return {
    userAgent: navigator.userAgent.slice(0, 400),
    platform: (
      navigator.userAgentData?.platform ??
      navigator.platform ??
      ""
    ).slice(0, 100),
    language: (navigator.language ?? "").slice(0, 20),
    screenW: window.screen.width,
    screenH: window.screen.height,
    keyboardType,
    timerResolutionMs: measureTimerResolution(),
  };
}

/**
 * Starts a session on the server.
 * @param form { participantCode, materialId, materialTitle, consent: {logging, storeText, camera, mic},
 *               keyboardType, adminToken }
 *   adminToken is sent once to start the session and never stored in the browser.
 * @returns the active session { sessionId, startEpochMs, participantCode, materialId, materialTitle,
 *                               consent, conditions, ui }
 *   conditions.aiBox  is the AI box shown in this session
 *   ui.testTools      is the testing strip shown
 */
export async function startSession({
  participantCode,
  materialId,
  materialTitle,
  consent,
  keyboardType,
  adminToken,
}) {
  const device = describeDevice(keyboardType);
  const startEpochMs = nowEpochMs();

  const res = await fetch("/api/sessions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-admin-token": adminToken ?? "",
    },
    body: JSON.stringify({
      participantCode,
      materialId,
      consent,
      device,
      clientStartEpochMs: startEpochMs,
      appVersion: APP_VERSION,
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      (
        data.errors ?? ["Could not start the session. Is the server running?"]
      ).join(" "),
    );
  }

  const active = {
    sessionId: data.sessionId,
    startEpochMs,
    participantCode,
    materialId,
    materialTitle: materialTitle ?? null,
    consent,
    conditions: data.conditions ?? { aiBox: true },
    ui: data.ui ?? { testTools: true },
  };
  sessionStorage.setItem(ACTIVE_KEY, JSON.stringify(active));
  return active;
}

export function getActiveSession() {
  try {
    return JSON.parse(sessionStorage.getItem(ACTIVE_KEY) ?? "null");
  } catch {
    return null;
  }
}

export function clearActiveSession() {
  try {
    sessionStorage.removeItem(ACTIVE_KEY);
  } catch {
    // nothing to clear
  }
}
