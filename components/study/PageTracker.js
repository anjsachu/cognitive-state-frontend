"use client";

// components/study/PageTracker.js
// Logs what happens on the page as a whole:
// - the learner leaves or comes back to the browser window
// - mouse movement and clicks, added up once per second
// (Switching tabs is logged by the EventLogger itself, so it is never lost when a tab closes.)
// Renders nothing.

import { useEffect } from "react";
import { useLogger } from "./LoggerProvider.js";

export default function PageTracker() {
  const { session, log } = useLogger();

  useEffect(() => {
    if (!session) return;

    let distance = 0;
    let clicks = 0;
    let lastX = null;
    let lastY = null;

    const onMove = (e) => {
      if (lastX !== null)
        distance += Math.hypot(e.clientX - lastX, e.clientY - lastY);
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onClick = () => {
      clicks += 1;
    };
    const onFocus = (e) =>
      log("focus", { target: "page", focused: true }, e.timeStamp);
    const onBlur = (e) =>
      log("focus", { target: "page", focused: false }, e.timeStamp);

    const everySecond = setInterval(() => {
      if (distance > 0 || clicks > 0) {
        log("mouse", {
          target: "page",
          mouseDist: Math.round(distance),
          clicks,
        });
        distance = 0;
        clicks = 0;
      }
    }, 1000);

    window.addEventListener("mousemove", onMove, { passive: true });
    window.addEventListener("mousedown", onClick);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);

    return () => {
      clearInterval(everySecond);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mousedown", onClick);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
    };
  }, [session, log]);

  return null;
}
