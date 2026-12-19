// lib/quiz.js
// The knowledge test of a lecture: the same multiple-choice questions before and after reading,
// so the data shows what each participant learned. Used by the Researcher tools (to check a test
// while it is typed), the server (to save it and to score answers) and nowhere else: the right
// answers never go to a participant's browser.
//
// A test is written as plain text, one question after the other:
//
//   1. Which source does the plan use as the main label?
//   - The camera and voice model outputs
//   * The learner's answer to the quick probe
//   - The condition of the learning block
//
//   "- " is a wrong answer, "* " the right one (exactly one per question), 2 to 6 answers.
//   "I don't know" is added to every question automatically, so leave it out.
//   A line starting with a number ("2." or "2)") starts the next question; any other line
//   before the answers continues the question. Lines starting with # are notes for you.
//
// Every test gets a version (a short code made from its questions), saved with every answer,
// so the analysis never mixes two versions of a test.

export const MAX_QUESTIONS = 20;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 6;
export const MAX_TEXT_LENGTH = 20000;
export const MAX_QUESTION_LENGTH = 500;
export const MAX_OPTION_LENGTH = 300;
export const DONT_KNOW = "dk";
export const DONT_KNOW_LABEL = "I don't know";
export const LETTERS = "abcdef";
export const PHASES = ["pre", "post"];

const NUMBERED = /^(?:q\s*)?\d{1,2}\s*[.):]\s*/i;
const OPTION = /^([-*])\s+(.*)$/;
const DONT_KNOW_TEXT = /^i\s*(do\s*not|don'?t)\s*know\.?$/i;

/**
 * Reads a test written as text.
 * @returns { questions: [{ number, text, options: [text], answer: index }], errors: ["Line 4: ..."] }
 *   An empty text gives no questions and no errors (no test).
 */
export function parseQuiz(source) {
  const text = String(source ?? "");
  const errors = [];
  if (text.length > MAX_TEXT_LENGTH) {
    return {
      questions: [],
      errors: [`The test is too long (at most ${MAX_TEXT_LENGTH} characters).`],
    };
  }

  const questions = [];
  let current = null;

  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    const where = `Line ${index + 1}`;
    if (!line || line.startsWith("#")) return;

    const option = OPTION.exec(line);
    if (option) {
      if (!current) {
        errors.push(
          `${where}: an answer before any question. Write the question first.`,
        );
        return;
      }
      const optionText = option[2].trim();
      if (DONT_KNOW_TEXT.test(optionText)) {
        errors.push(
          `${where}: leave out "I don't know". Every question gets it automatically.`,
        );
        return;
      }
      if (optionText.length > MAX_OPTION_LENGTH) {
        errors.push(
          `${where}: this answer is too long (at most ${MAX_OPTION_LENGTH} characters).`,
        );
      }
      current.options.push(optionText);
      if (option[1] === "*") current.right.push(current.options.length - 1);
      return;
    }

    if (current && current.options.length === 0 && !NUMBERED.test(line)) {
      current.text = `${current.text} ${line}`; // the question goes on
      return;
    }
    current = {
      text: line.replace(NUMBERED, "").trim(),
      line: index + 1,
      options: [],
      right: [],
    };
    questions.push(current);
  });

  questions.forEach((q, i) => {
    const where = `Question ${i + 1} (line ${q.line})`;
    if (!q.text) errors.push(`${where}: the question has no text.`);
    if (q.text.length > MAX_QUESTION_LENGTH) {
      errors.push(
        `${where}: the question is too long (at most ${MAX_QUESTION_LENGTH} characters).`,
      );
    }
    if (q.options.length < MIN_OPTIONS) {
      errors.push(
        `${where}: needs at least ${MIN_OPTIONS} answers, each on a line starting with "- " or "* ".`,
      );
    }
    if (q.options.length > MAX_OPTIONS)
      errors.push(
        `${where}: has ${q.options.length} answers; at most ${MAX_OPTIONS}.`,
      );
    if (q.right.length === 0 && q.options.length > 0) {
      errors.push(`${where}: mark the right answer with "* " instead of "- ".`);
    }
    if (q.right.length > 1)
      errors.push(
        `${where}: has ${q.right.length} answers marked right; mark exactly one.`,
      );
    const seen = new Set();
    for (const option of q.options) {
      const key = option.toLowerCase();
      if (seen.has(key))
        errors.push(`${where}: the answer "${option}" appears twice.`);
      seen.add(key);
    }
  });
  if (questions.length > MAX_QUESTIONS) {
    errors.push(
      `The test has ${questions.length} questions; at most ${MAX_QUESTIONS}.`,
    );
  }

  return {
    questions: questions.map((q, i) => ({
      number: i + 1,
      text: q.text,
      options: q.options,
      answer: q.right[0] ?? -1,
    })),
    errors,
  };
}

// A short code for a set of questions (FNV-1a), the same in the browser and on the server.
// It starts with "q", so spreadsheets and pandas never read it as a number (e.g. "00012e45").
export function quizVersion(questions) {
  const text = JSON.stringify(
    questions.map((q) => [q.text, q.options, q.answer]),
  );
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `q${hash.toString(16).padStart(8, "0")}`;
}

// What a participant's browser gets: the questions without the right answers
export function publicQuiz(quiz) {
  if (!quiz?.questions?.length) return null;
  return {
    version: quiz.version,
    questions: quiz.questions.map(({ number, text, options }) => ({
      number,
      text,
      options,
    })),
  };
}

/**
 * Scores a participant's answers.
 * @param answers { "1": 0, "2": "dk", ... }: per question number the chosen answer (0 = the first
 *                as written) or "dk" for "I don't know"
 * @returns { result: { score, total, dontKnow, answers: "1:b:1;2:dk:0;..." } } or { error }
 *   In answers: question number, the chosen answer as a letter (a = the first as written) or dk,
 *   and 1 if it was right, 0 if not.
 */
export function scoreQuiz(quiz, answers) {
  if (!answers || typeof answers !== "object")
    return { error: "answers are missing" };
  let score = 0;
  let dontKnow = 0;
  const codes = [];
  for (const q of quiz.questions) {
    const chosen = answers[String(q.number)];
    if (chosen === DONT_KNOW) {
      dontKnow++;
      codes.push(`${q.number}:${DONT_KNOW}:0`);
      continue;
    }
    if (!Number.isInteger(chosen) || chosen < 0 || chosen >= q.options.length) {
      return { error: `question ${q.number} has no valid answer` };
    }
    const right = chosen === q.answer;
    if (right) score++;
    codes.push(`${q.number}:${LETTERS[chosen]}:${right ? 1 : 0}`);
  }
  return {
    result: {
      score,
      total: quiz.questions.length,
      dontKnow,
      answers: codes.join(";"),
    },
  };
}
