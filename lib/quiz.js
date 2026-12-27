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
      current.text = `${current.text} ${line}`;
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
