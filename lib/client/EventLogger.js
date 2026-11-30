// lib/client/EventLogger.js
// Collects events in the browser and sends them to /api/events in batches.
//
// - Every event gets a sequence number (0, 1, 2 ...) and a time t (ms since the session started).
// - Sends every 5 seconds, or straight away when 500 events are waiting.
// - Keeps unsent events in the browser's localStorage, so a crash or reload loses nothing.
// - If the server or the internet is down, it waits longer between tries (5 s, 10 s, 20 s ... up to 60 s).
// - Sends what is left when the tab is hidden or closed, and records when the tab is hidden or shown.
// - While the page is closing, every new event is written to the backup at once, so nothing is lost.
//
// Sending an event twice is harmless: the server keeps only one copy.

import { nowEpochMs, eventEpochMs } from "./clock.js";

const BACKUP_PREFIX = "studylog:backup:";
const SEQ_PREFIX = "studylog:nextSeq:";
const KEEPALIVE_MAX_BYTES = 60000; // browsers cap requests sent while a tab closes at 64 KB
const MAX_RETRY_DELAY_MS = 60000;

const encoder = new TextEncoder();
const byteSize = (value) => encoder.encode(JSON.stringify(value)).length;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const round3 = (n) => Math.round(n * 1000) / 1000;

export class EventLogger {
  constructor({
    sessionId,
    startEpochMs,
    eventsUrl = "/api/events",
    endUrl = "/api/sessions/end",
    flushEveryMs = 5000,
    maxBatch = 500,
    onStatus = () => {},
  }) {
    this.sessionId = sessionId;
    this.startEpochMs = startEpochMs;
    this.eventsUrl = eventsUrl;
    this.endUrl = endUrl;
    this.flushEveryMs = flushEveryMs;
    this.maxBatch = maxBatch;
    this.onStatus = onStatus;

    this.buffer = [];
    this.nextSeq = 0;
    this.lastT = 0;
    this.inFlight = false;
    this.lastFlushAt = 0;
    this.retryAt = 0;
    this.retryDelay = flushEveryMs;
    this.timer = null;
    this.stopped = false;
    this.unloading = false; // true after "pagehide": the page is closing or reloading
    this.stats = {
      logged: 0,
      sent: 0,
      duplicates: 0,
      rejected: 0,
      lastError: null,
      fatal: null,
    };

    this.handleVisibility = this.handleVisibility.bind(this);
    this.handlePageHide = this.handlePageHide.bind(this);
    this.handlePageShow = this.handlePageShow.bind(this);
    this.restoreBackup();
  }

  // ---------- time and logging ----------

  // ms since the session started
  now() {
    return Math.max(0, round3(nowEpochMs() - this.startEpochMs));
  }

  /**
   * Records one event.
   * @param type       one of EVENT_TYPES in lib/eventSchema.js
   * @param fields     extra fields, e.g. { target: "notes", keyCat: "letter" }
   * @param timeStamp  optional: the DOM event's own event.timeStamp, for exact key timing
   */
  log(type, fields = {}, timeStamp) {
    if (this.stopped || this.stats.fatal) return null;

    const epoch =
      typeof timeStamp === "number" ? eventEpochMs(timeStamp) : nowEpochMs();
    // Time never goes backwards, so the order of t always matches the order of seq
    const t = Math.max(
      this.lastT,
      Math.max(0, round3(epoch - this.startEpochMs)),
    );
    this.lastT = t;

    const event = { ...fields, seq: this.nextSeq, t, type };
    this.nextSeq += 1;
    this.buffer.push(event);
    this.stats.logged += 1;

    // Remember the next number right away, so a reload never reuses one
    try {
      localStorage.setItem(SEQ_PREFIX + this.sessionId, String(this.nextSeq));
    } catch {
      // storage unavailable: the in-memory buffer still works
    }

    if (this.unloading)
      this.saveBackup(); // the page may be gone before the next send
    else if (this.buffer.length >= this.maxBatch) this.flush();
    return event;
  }

  // ---------- backup in localStorage ----------

  backupKey() {
    return BACKUP_PREFIX + this.sessionId;
  }

  saveBackup() {
    try {
      if (this.buffer.length > 0)
        localStorage.setItem(this.backupKey(), JSON.stringify(this.buffer));
      else localStorage.removeItem(this.backupKey());
    } catch {
      this.stats.lastError =
        "Could not back up events in this browser (storage full?)";
    }
  }

  restoreBackup() {
    try {
      const saved = JSON.parse(localStorage.getItem(this.backupKey()) ?? "[]");
      this.buffer = Array.isArray(saved) ? saved : [];
      const savedSeq =
        Number(localStorage.getItem(SEQ_PREFIX + this.sessionId) ?? 0) || 0;
      const maxSeqInBuffer = this.buffer.reduce(
        (max, e) => Math.max(max, e.seq),
        -1,
      );
      this.nextSeq = Math.max(savedSeq, maxSeqInBuffer + 1);
      this.lastT = this.buffer.reduce((max, e) => Math.max(max, e.t), 0);
    } catch {
      this.buffer = [];
    }
  }

  clearBackup() {
    try {
      localStorage.removeItem(this.backupKey());
      localStorage.removeItem(SEQ_PREFIX + this.sessionId);
    } catch {
      // nothing to clear
    }
  }

  // ---------- running ----------

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), 1000);
    document.addEventListener("visibilitychange", this.handleVisibility);
    window.addEventListener("pagehide", this.handlePageHide);
    window.addEventListener("pageshow", this.handlePageShow);
    this.notify();
    if (this.buffer.length > 0) this.flush(); // send anything left from before a reload
  }

  // Stops the timer and listeners without ending the session (e.g. when React unmounts)
  detach() {
    clearInterval(this.timer);
    this.timer = null;
    document.removeEventListener("visibilitychange", this.handleVisibility);
    window.removeEventListener("pagehide", this.handlePageHide);
    window.removeEventListener("pageshow", this.handlePageShow);
    this.saveBackup();
  }

  tick() {
    this.saveBackup();
    const now = Date.now();
    const due =
      now - this.lastFlushAt >= this.flushEveryMs && now >= this.retryAt;
    if (due && !this.inFlight && this.buffer.length > 0) this.flush();
    this.notify();
  }

  // Tab hidden or shown. Logged here, before sending, so the event is part of the send.
  handleVisibility(e) {
    const visible = document.visibilityState === "visible";
    this.log("visibility", { target: "page", visible }, e.timeStamp);
    if (!visible) {
      this.saveBackup();
      this.flush({ keepalive: true });
    }
  }

  // The page is closing or reloading
  handlePageHide() {
    this.unloading = true;
    this.saveBackup();
    this.flush({ keepalive: true });
  }

  // The page came back from the browser's back/forward cache
  handlePageShow(e) {
    if (e.persisted) this.unloading = false;
  }

  // ---------- sending ----------

  takeBatch(keepalive) {
    if (!keepalive) return this.buffer.slice(0, this.maxBatch);
    // While a tab closes, a request may be at most 64 KB
    const batch = [];
    let bytes = 100;
    for (const event of this.buffer) {
      const size = byteSize(event) + 1;
      if (
        batch.length > 0 &&
        (bytes + size > KEEPALIVE_MAX_BYTES || batch.length >= this.maxBatch)
      )
        break;
      batch.push(event);
      bytes += size;
    }
    return batch;
  }

  removeSent(batch) {
    const sent = new Set(batch.map((e) => e.seq));
    this.buffer = this.buffer.filter((e) => !sent.has(e.seq));
  }

  async flush({ keepalive = false } = {}) {
    if (this.buffer.length === 0 || this.stats.fatal) return;
    if (!keepalive && this.inFlight) return;

    const batch = this.takeBatch(keepalive);
    if (!keepalive) this.inFlight = true;
    this.lastFlushAt = Date.now();

    try {
      const res = await fetch(this.eventsUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: this.sessionId, events: batch }),
        keepalive,
      });

      if (res.ok) {
        const data = await res.json();
        this.removeSent(batch);
        this.stats.sent += data.inserted ?? 0;
        this.stats.duplicates += data.duplicates ?? 0;
        this.stats.rejected += data.rejected?.length ?? 0;
        if (data.rejected?.length)
          console.warn("[logger] server rejected events:", data.rejected);
        this.retryDelay = this.flushEveryMs;
        this.retryAt = 0;
        this.stats.lastError = null;
      } else if (res.status === 413) {
        // Batch too big for the server: try smaller batches
        this.maxBatch = Math.max(50, Math.floor(this.maxBatch / 2));
      } else if (res.status === 404) {
        this.stats.fatal =
          "The server does not know this session. Please start a new session.";
      } else if (res.status >= 400 && res.status < 500) {
        // The server will never accept this batch: drop it so it doesn't block the rest
        this.removeSent(batch);
        this.stats.lastError = `Server refused a batch (${res.status})`;
        console.error(
          "[logger] batch refused:",
          res.status,
          await res.text().catch(() => ""),
        );
      } else {
        throw new Error(`Server error ${res.status}`);
      }
    } catch (err) {
      const offline =
        typeof navigator !== "undefined" && navigator.onLine === false;
      this.stats.lastError = offline
        ? "Offline, will retry"
        : `${err.message}, will retry`;
      this.retryAt = Date.now() + this.retryDelay;
      this.retryDelay = Math.min(this.retryDelay * 2, MAX_RETRY_DELAY_MS);
    } finally {
      if (!keepalive) this.inFlight = false;
      this.saveBackup();
      this.notify();
    }

    // Still a full batch waiting and no problem? Send the next one now.
    const canSendMore = !this.stats.fatal && Date.now() >= this.retryAt;
    if (!keepalive && canSendMore && this.buffer.length >= this.maxBatch)
      await this.flush();
  }

  // Sends everything, then tells the server the session is over.
  async stop(reason = "completed") {
    if (this.stopped)
      return { allSent: this.buffer.length === 0, left: this.buffer.length };

    this.log("marker", { target: "page", label: "session_end" });
    this.detach();

    for (let wait = 0; this.inFlight && wait < 100; wait++) await sleep(50);

    for (
      let round = 0;
      round < 50 && this.buffer.length > 0 && !this.stats.fatal;
      round++
    ) {
      const before = this.buffer.length;
      await this.flush();
      if (this.buffer.length >= before) break; // no progress (offline?): stop trying
    }

    const allSent = this.buffer.length === 0;
    try {
      await fetch(this.endUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: this.sessionId,
          reason,
          t: this.now(),
        }),
      });
    } catch {
      // the session will simply stay "active" on the server
    }

    this.stopped = true;
    if (allSent) this.clearBackup();
    else this.saveBackup(); // sent next time the study page opens
    this.notify();
    return { allSent, left: this.buffer.length };
  }

  // ---------- status for the screen ----------

  status() {
    return {
      sessionId: this.sessionId,
      waiting: this.buffer.length,
      logged: this.stats.logged,
      sent: this.stats.sent,
      duplicates: this.stats.duplicates,
      rejected: this.stats.rejected,
      lastError: this.stats.lastError,
      fatal: this.stats.fatal,
      retryInMs: Math.max(0, this.retryAt - Date.now()),
      stopped: this.stopped,
    };
  }

  notify() {
    try {
      this.onStatus(this.status());
    } catch {
      // a broken status display must never stop logging
    }
  }

  // ---------- leftovers from earlier visits ----------

  // Sends events saved in this browser by sessions that didn't finish sending
  // (e.g. the tab was closed while offline). Safe to call on every page load.
  static async sendLeftovers({
    exceptSessionId = null,
    eventsUrl = "/api/events",
  } = {}) {
    let keys;
    try {
      keys = Object.keys(localStorage).filter((k) =>
        k.startsWith(BACKUP_PREFIX),
      );
    } catch {
      return;
    }

    for (const key of keys) {
      const sessionId = key.slice(BACKUP_PREFIX.length);
      if (sessionId === exceptSessionId) continue;

      let events;
      try {
        events = JSON.parse(localStorage.getItem(key) ?? "[]");
      } catch {
        events = [];
      }

      let done = true;
      for (let i = 0; i < events.length && done; i += 500) {
        try {
          const res = await fetch(eventsUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              sessionId,
              events: events.slice(i, i + 500),
            }),
          });
          // 2xx = saved; other 4xx (e.g. 404 unknown session) = will never be accepted
          done =
            res.ok ||
            (res.status >= 400 && res.status < 500 && res.status !== 413);
        } catch {
          done = false; // offline: try again next time
        }
      }

      if (done) {
        localStorage.removeItem(key);
        localStorage.removeItem(SEQ_PREFIX + sessionId);
      }
    }
  }
}
