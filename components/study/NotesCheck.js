"use client";

// components/study/NotesCheck.js
// Checks the learner's notes against the lecture while they work (step 2b):
//
//   every tickSeconds (30 s), when the notes changed, they are split into pieces (one per line,
//   lib/notesPieces.js) and sent to /api/notes/check, which places each piece in a section of the
//   content map and measures how much of it is copied word for word from the lecture
//   a piece that stayed the same for one look (so 30 to 60 s after the learner stopped changing
//   it) is checked once: the AI says whether it is correct, partly correct, wrong or unclear
//   compared with its section's text (or "not_checked" without an AI, with the check switched
//   off, or when the session's AI requests are used up)
//   when the learner ends the session, every piece not checked yet is checked straight away
//   (the session stays open for the last questions and the quiz while that happens)
//
// Recorded (notes_check events):
//   label "piece"    once per new piece: noteId, sectionId (where its words show it belongs),
//                    typedSectionId (the section on screen when it was typed), placedBy ("words",
//                    or "screen": its words don't show its section, so it was judged against
//                    typedSectionId), match, words, copiedShare, verdict, modelVersion; the piece's
//                    text and the AI's reason only with text consent
//   label "summary"  whenever the notes as a whole change: notePieces, sectionsCovered,
//                    keyIdeasCovered, keyIdeasTotal, notesWrong, notesPartly, copiedShare
// Participants see nothing of this; the testing strip shows it.
//
//   <NotesCheckProvider finishing={...}> … </NotesCheckProvider>   around the workspace
//   const notes = useNotesCheck();
//     { mapped, ai, summary: { notes, sectionsCovered, checked, wrong, partly, copiedShare,
//       keyIdeas, keyIdeasCovered }, problems: [{ sectionId, number, title, wrong, partly, at }],
//       gaps: { s3: [0, 2], ... } }
//   problems: the sections the notes got wrong or partly wrong, newest first (for the lessons)
//   gaps: per section, the key ideas (positions in the content map) the notes don't mention yet
//         (for "missing from your notes", Lessons.js)

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useLogger } from "./LoggerProvider.js";
import { getNotesText } from "../../lib/client/notes.js";
import { getCurrentSection } from "../../lib/client/position.js";
import { VERDICTS, splitPieces } from "../../lib/notesPieces.js";
import rules from "../../lib/notesCheck.json";

const storeKey = (sessionId) => `studylog:notescheck:${sessionId}`;
const EMPTY = { mapped: null, ai: null, summary: null, problems: [], gaps: {} };
const NotesCheckContext = createContext(EMPTY);

function load(sessionId) {
  try {
    return JSON.parse(localStorage.getItem(storeKey(sessionId)) ?? "{}");
  } catch {
    return {};
  }
}

// The notes as they are now: what the testing strip shows and step 3 will use
function summarise(results, verdicts, coverage) {
  const verdictOf = (r) => verdicts.get(r.id)?.verdict ?? null;
  const words = results.reduce((sum, r) => sum + r.words, 0);
  const copied = results.reduce((sum, r) => sum + r.copiedShare * r.words, 0);
  const titles = new Map(coverage.sections.map((s) => [s.id, s]));
  const bySection = new Map();
  for (const r of results) {
    const verdict = verdictOf(r);
    if ((verdict !== "wrong" && verdict !== "partly") || !r.sectionId) continue;
    const s = bySection.get(r.sectionId) ?? {
      sectionId: r.sectionId,
      number: titles.get(r.sectionId)?.number,
      title: titles.get(r.sectionId)?.title,
      wrong: 0,
      partly: 0,
      at: 0,
    };
    s[verdict] += 1;
    s.at = Math.max(s.at, verdicts.get(r.id).at);
    bySection.set(r.sectionId, s);
  }
  return {
    summary: {
      notes: results.length,
      sectionsCovered: coverage.sectionsCovered,
      checked: results.filter((r) => VERDICTS.includes(verdictOf(r))).length,
      wrong: results.filter((r) => verdictOf(r) === "wrong").length,
      partly: results.filter((r) => verdictOf(r) === "partly").length,
      copiedShare: words ? Math.round((copied / words) * 100) / 100 : 0,
      keyIdeas: coverage.keyIdeas,
      keyIdeasCovered: coverage.keyIdeasCovered,
    },
    problems: [...bySection.values()].sort((a, b) => b.at - a.at),
    gaps: Object.fromEntries(
      coverage.sections.map((s) => [s.id, s.missingIdeas ?? []]),
    ),
  };
}

export function NotesCheckProvider({ finishing = false, children }) {
  const { session, log, onEvent, registerBeforeEnd } = useLogger();
  const [state, setState] = useState(EMPTY);
  const finishingRef = useRef(finishing);
  const runRef = useRef(null);
  finishingRef.current = finishing;
  const sessionId = session?.sessionId;
  const storeText = session?.consent?.storeText === true;

  useEffect(() => {
    if (!sessionId) return;
    const stored = load(sessionId);
    const verdicts = new Map(Object.entries(stored.verdicts ?? {})); // pieceId → { verdict, at }
    const typedIn = new Map(Object.entries(stored.typedIn ?? {})); // pieceId → section on screen when typed
    let lastSummary = stored.lastSummary ?? null;
    let lastEditSection = null;
    let seenBefore = new Set(); // the pieces at the last look
    let lastSent = null;
    let busy = false;
    let again = false; // "End session" came while a look was under way: look again right after it
    let stopped = false;
    let timer = null;

    const save = () => {
      try {
        localStorage.setItem(
          storeKey(sessionId),
          JSON.stringify({
            verdicts: Object.fromEntries(verdicts),
            typedIn: Object.fromEntries(typedIn),
            lastSummary,
          }),
        );
      } catch {
        // storage full or blocked: pieces may be checked again after a reload
      }
    };

    // the section on screen at the last change of the notes
    const stopListening = onEvent((event) => {
      if (event.type === "edit" && event.target === "notes")
        lastEditSection = event.sectionId ?? getCurrentSection();
    });

    const run = async () => {
      if (stopped) return;
      if (busy) {
        if (finishingRef.current) again = true;
        return;
      }
      const text = getNotesText();
      if (text === null) return;
      const pieces = splitPieces(text, rules);
      for (const p of pieces)
        if (!typedIn.has(p.id))
          typedIn.set(p.id, lastEditSection ?? getCurrentSection() ?? "");
      const toCheck = new Set(
        pieces
          .filter(
            (p) =>
              !verdicts.has(p.id) &&
              (finishingRef.current || seenBefore.has(p.id)),
          )
          .map((p) => p.id),
      );
      seenBefore = new Set(pieces.map((p) => p.id));
      const key = pieces.map((p) => p.id).join(",");
      if (key === lastSent && toCheck.size === 0) return; // nothing new

      busy = true;
      try {
        const res = await fetch("/api/notes/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionId,
            pieces: pieces.map((p) => ({
              id: p.id,
              text: p.text,
              check: toCheck.has(p.id),
              ...(typedIn.get(p.id)
                ? { typedSectionId: typedIn.get(p.id) }
                : {}),
            })),
          }),
        });
        const data = await res.json().catch(() => null);
        if (stopped || !res.ok || !data?.ok) return; // try again at the next look
        lastSent = key;
        if (!data.mapped) {
          clearInterval(timer); // no content map: nothing to compare the notes with
          setState({ ...EMPTY, mapped: false });
          return;
        }

        const byId = new Map(pieces.map((p) => [p.id, p]));
        for (const r of data.pieces) {
          if (typeof r.verdict !== "string" || verdicts.has(r.id)) continue; // null: ask again next time
          verdicts.set(r.id, { verdict: r.verdict, at: Date.now() });
          const fields = {
            target: "notes",
            label: "piece",
            noteId: r.id,
            verdict: r.verdict,
            words: r.words,
            match: r.match,
            copiedShare: r.copiedShare,
            modelVersion: data.model,
          };
          if (r.sectionId && r.placedBy !== "screen")
            fields.sectionId = r.sectionId;
          if (r.placedBy) fields.placedBy = r.placedBy;
          if (typedIn.get(r.id)) fields.typedSectionId = typedIn.get(r.id);
          if (storeText) {
            fields.text = byId.get(r.id)?.text;
            if (r.reason) fields.checkReason = r.reason;
          }
          log("notes_check", fields);
        }

        const { summary, problems, gaps } = summarise(
          data.pieces,
          verdicts,
          data.coverage,
        );
        const summaryKey = JSON.stringify(summary);
        if (summaryKey !== lastSummary) {
          lastSummary = summaryKey;
          log("notes_check", {
            target: "notes",
            label: "summary",
            notePieces: summary.notes,
            sectionsCovered: summary.sectionsCovered,
            keyIdeasCovered: summary.keyIdeasCovered,
            keyIdeasTotal: summary.keyIdeas,
            notesWrong: summary.wrong,
            notesPartly: summary.partly,
            copiedShare: summary.copiedShare,
            modelVersion: data.model,
          });
        }
        save();
        setState({ mapped: true, ai: data.ai, summary, problems, gaps });
      } catch {
        // offline for a moment: the next look tries again
      } finally {
        busy = false;
        if (again) {
          again = false;
          run();
        }
      }
    };

    runRef.current = run;
    timer = setInterval(run, rules.tickSeconds * 1000);
    const unregisterEnd = registerBeforeEnd(() => {
      stopped = true;
      try {
        localStorage.removeItem(storeKey(sessionId));
      } catch {
        // nothing to remove
      }
    });

    return () => {
      stopped = true;
      clearInterval(timer);
      stopListening();
      unregisterEnd();
      runRef.current = null;
      setState(EMPTY);
    };
  }, [sessionId, storeText, log, onEvent, registerBeforeEnd]);

  // "End session": check every piece that isn't checked yet, now
  useEffect(() => {
    if (finishing) runRef.current?.();
  }, [finishing]);

  return (
    <NotesCheckContext.Provider value={state}>
      {children}
    </NotesCheckContext.Provider>
  );
}

export function useNotesCheck() {
  return useContext(NotesCheckContext);
}

const AI_NOTES = {
  off: " (AI check switched off)",
  test: " (test mode: no AI check)",
  limit: " (the session's AI checks are used up)",
  error: " (the AI didn't answer, trying again)",
};

// For the testing strip, e.g. "4 notes on 3 sections, 3 checked, 1 wrong (2. Summary), 25 % copied"
export function describeNotes({ mapped, ai, summary, problems }) {
  if (mapped === false) return "no content map for this lecture";
  if (!summary) return "nothing checked yet";
  const s = summary;
  const worst = problems.find((p) => p.wrong > 0) ?? problems[0];
  const where = worst ? ` (${worst.number}. ${worst.title})` : "";
  return (
    `${s.notes} note${s.notes === 1 ? "" : "s"} on ${s.sectionsCovered} section${s.sectionsCovered === 1 ? "" : "s"}, ` +
    `${s.checked} checked, ${s.wrong} wrong${s.partly ? `, ${s.partly} partly` : ""}${where}, ` +
    `${Math.round(s.copiedShare * 100)} % copied${AI_NOTES[ai] ?? ""}`
  );
}
