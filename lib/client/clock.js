// lib/client/clock.js
// Time helpers for the browser.

// Current time in ms since 1970, with sub-millisecond precision.
// Uses the same clock before and after a page reload, so session times keep counting.
export function nowEpochMs() {
  return performance.timeOrigin + performance.now();
}

// Turns an event's own timestamp (e.g. a key press) into ms since 1970.
export function eventEpochMs(timeStamp) {
  return performance.timeOrigin + timeStamp;
}

// The smallest time step this browser's timer can show, in ms.
// Browsers round timers on purpose; some privacy settings round them a lot.
// Runs for at most `maxMs` milliseconds.
export function measureTimerResolution(maxMs = 50) {
  const deadline = Date.now() + maxMs;
  let last = performance.now();
  let smallest = Infinity;
  let steps = 0;

  while (Date.now() < deadline && steps < 200) {
    const t = performance.now();
    if (t !== last) {
      smallest = Math.min(smallest, t - last);
      last = t;
      steps += 1;
    }
  }

  // If the timer never moved, its steps are at least as long as the test
  return Number.isFinite(smallest) ? Math.round(smallest * 1000) / 1000 : maxMs;
}
