"use client";

// components/study/ContentMap.js
// The content map of a lecture, for researchers (see lib/contentMap.js): make it, see its sections
// with their key ideas and items, and remove items that aren't good.
//
//   <ContentMapPanel material={m} api={api} onChanged={reload} />   Researcher tools → Lectures
//   makeContentMap(api, materialId)                                  makes it; resolves to the reply
//   useSeconds(running)                                              seconds since running became true
//   describeMap(summary)                                             "13 sections, 27 items and a quiz of 9 questions"
//
// The map holds the quiz with its right answers, so it is only shown in the Researcher tools,
// never where a participant can see it (the session set-up only shows how big it is).

import { useEffect, useState } from "react";
import { Icon } from "./ui.js";
import "./contentmap.css";

const DAY = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});
const KIND = {
  question: "Check question",
  flashcard: "Flashcard",
  explanation: "Simpler explanation",
  example: "Worked example",
};

export async function makeContentMap(api, materialId) {
  return api.json("/api/admin/materials/map", {
    method: "POST",
    body: { materialId },
  });
}

export function useSeconds(running) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return;
    setSeconds(0);
    const started = Date.now();
    const timer = setInterval(
      () => setSeconds(Math.round((Date.now() - started) / 1000)),
      1000,
    );
    return () => clearInterval(timer);
  }, [running]);
  return seconds;
}

export function summarise(contentMap) {
  if (!contentMap?.sections) return null;
  const items = contentMap.sections.flatMap((s) => s.items);
  return {
    sections: contentMap.sections.length,
    items: items.filter((item) => !item.forQuiz).length,
    quizQuestions: items.filter((item) => item.forQuiz).length,
    dropped: contentMap.dropped ?? 0,
    failedSections: contentMap.failedSections ?? 0,
    madeWith: contentMap.madeWith,
    madeAt: contentMap.madeAt,
  };
}

export function describeMap(summary) {
  if (!summary) return "No content map yet.";
  const quiz = summary.quizQuestions
    ? ` and a quiz of ${summary.quizQuestions} questions`
    : ", no quiz";
  return `${summary.sections} sections, ${summary.items} items for micro-lessons${quiz}.`;
}

function pagesOf(section) {
  const first = section.start.page;
  const last =
    section.end.y < 0.05 && section.end.page > first
      ? section.end.page - 1
      : section.end.page;
  return first === last ? `page ${first}` : `pages ${first}–${last}`;
}

function Source({ item }) {
  return (
    <p className="mapSource">
      Page {item.page}: &ldquo;{item.quote}&rdquo;
    </p>
  );
}

function Item({ item, onRemove, busy }) {
  return (
    <li className="mapItem">
      <div className="mapItemHead">
        <span className="mapKind">{KIND[item.kind] ?? item.kind}</span>
        {item.forQuiz ? (
          <span className="mapInQuiz" title="Change it under Knowledge test">
            In the quiz
          </span>
        ) : (
          <button
            type="button"
            className="mapRemove"
            onClick={() => onRemove(item)}
            disabled={busy}
          >
            Remove
          </button>
        )}
      </div>
      {item.kind === "question" && (
        <>
          <p className="mapText">{item.question}</p>
          <ol className="mapOptions">
            {item.options.map((option, i) => (
              <li
                key={option}
                className={i === item.answer ? "right" : undefined}
              >
                {option}
                {i === item.answer && (
                  <span className="srOnly"> (right answer)</span>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
      {item.kind === "flashcard" && (
        <p className="mapText">
          <b>{item.front}</b> <span aria-hidden="true">→</span>
          <span className="srOnly">answer:</span> {item.back}
        </p>
      )}
      {(item.kind === "explanation" || item.kind === "example") && (
        <p className="mapText">{item.text}</p>
      )}
      <Source item={item} />
    </li>
  );
}

export function ContentMapPanel({ material, api, onChanged }) {
  const map = material.contentMap;
  const summary = summarise(map);
  const [making, setMaking] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [message, setMessage] = useState(null);
  const seconds = useSeconds(making);
  const canMake = material.pages?.some((p) => p.hasLines);

  async function make() {
    setConfirm(false);
    setMaking(true);
    setMessage(null);
    try {
      const data = await makeContentMap(api, material.materialId);
      setMessage({ error: false, text: `Made: ${describeMap(data.summary)}` });
      await onChanged();
    } catch (err) {
      setMessage({
        error: true,
        text: `The content map couldn't be made: ${err.message}`,
      });
    } finally {
      setMaking(false);
    }
  }

  async function remove(item) {
    setRemoving(item.id);
    setMessage(null);
    try {
      await api.json("/api/admin/materials/map", {
        method: "DELETE",
        body: { materialId: material.materialId, itemId: item.id },
      });
      await onChanged();
    } catch (err) {
      setMessage({ error: true, text: err.message });
    } finally {
      setRemoving(null);
    }
  }

  return (
    <div className="mapPanel">
      <p>
        The AI splits the lecture into sections by topic, writes down each
        one&apos;s key ideas and an item bank for micro-lessons, and makes the
        quiz from it (one question per section, kept out of the micro-lessons).
        Every item has to quote the PDF; items whose quote isn&apos;t in the
        lecture are dropped.
      </p>

      {making ? (
        <p className="mapStatus" role="status">
          Making the content map… {seconds} s. The AI reads the lecture and
          writes the items; this can take a minute or two.
        </p>
      ) : (
        <p className="mapStatus">
          {describeMap(summary)}
          {summary && (
            <span className="mapMeta">
              {" "}
              Made with {summary.madeWith}
              {summary.madeAt
                ? ` on ${DAY.format(new Date(summary.madeAt))}`
                : ""}
              .
              {summary.dropped > 0 &&
                ` ${summary.dropped} item(s) were dropped: their quote wasn't in the PDF or they were incomplete.`}
              {summary.failedSections > 0 &&
                ` For ${summary.failedSections} section(s) the AI wrote nothing usable.`}
            </span>
          )}
        </p>
      )}

      {!canMake && (
        <p className="errorLine">
          This PDF was uploaded before line positions were stored. Upload it
          again (tick Replace) to make a map.
        </p>
      )}

      <div className="buttonRow">
        {!confirm ? (
          <button
            type="button"
            className={summary ? "button ghost" : "button primary"}
            onClick={() => (summary ? setConfirm(true) : make())}
            disabled={making || !canMake}
          >
            <Icon name="refresh" />{" "}
            {summary ? "Make it again" : "Make the content map"}
          </button>
        ) : (
          <span className="mapConfirm">
            This replaces the map and the quiz (also a quiz you changed by
            hand).
            <button
              type="button"
              className="button primary small"
              onClick={make}
            >
              Yes, make it again
            </button>
            <button
              type="button"
              className="button ghost small"
              onClick={() => setConfirm(false)}
            >
              No
            </button>
          </span>
        )}
      </div>

      {message && !message.error && (
        <div className="successMessage" role="status">
          <Icon name="check" />
          <span>{message.text}</span>
        </div>
      )}
      {message?.error && (
        <p className="errorLine" role="alert">
          {message.text}
        </p>
      )}

      {map?.sections?.map((section, i) => (
        <details key={section.id} className="mapSection">
          <summary>
            <span className="mapNumber">{i + 1}</span>
            <b>{section.title}</b>
            <span className="mapMeta">
              {pagesOf(section)}, {section.words} words, {section.items.length}{" "}
              item{section.items.length === 1 ? "" : "s"}
            </span>
          </summary>
          {section.keyIdeas.length > 0 && (
            <>
              <h4>Key ideas</h4>
              <ul className="mapIdeas">
                {section.keyIdeas.map((idea) => (
                  <li key={idea}>{idea}</li>
                ))}
              </ul>
            </>
          )}
          {section.items.length > 0 ? (
            <ul className="mapItems">
              {section.items.map((item) => (
                <Item
                  key={item.id}
                  item={item}
                  onRemove={remove}
                  busy={removing !== null}
                />
              ))}
            </ul>
          ) : (
            <p className="mapMeta">No items for this section.</p>
          )}
        </details>
      ))}
    </div>
  );
}
