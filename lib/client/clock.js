export function nowEpochMs() {
  return performance.timeOrigin + performance.now();
}

export function eventEpochMs(timeStamp) {
  return performance.timeOrigin + timeStamp;
}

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

  return Number.isFinite(smallest) ? Math.round(smallest * 1000) / 1000 : maxMs;
}
