// lib/ai.js
// Answers a learner's question.
//
// For now this is a TEST AI: it waits a moment and gives a fixed answer, so the
// recording can be built and tested. To use a real AI later, change only this file.
// Keep the function name and what it returns: { answer: "...", model: "name-of-the-ai" }.
// "model" is saved with every answer, so the data shows which AI answered.

export const MAX_QUESTION_LENGTH = 2000;

const TEST_MODEL = "test";
const TEST_DELAY_MS = 800; // a real AI also takes a moment

/**
 * @param question    the learner's question (already trimmed, at most MAX_QUESTION_LENGTH characters)
 * @param materialId  the lecture PDF of this session, or null (a real AI can use its page texts)
 * @param page        the PDF page on screen when the question was sent, or null
 */
export async function answerQuestion({ question, materialId, page }) {
  await new Promise((resolve) => setTimeout(resolve, TEST_DELAY_MS));

  const where = page ? ` while you were on page ${page}` : "";
  const answer =
    `Test answer: the AI is not connected yet. ` +
    `Your question (${question.length} characters) was received${where}. ` +
    `In the real study, the AI's answer about ${materialId && materialId !== "none" ? "the lecture" : "your question"} will appear here.`;

  return { answer, model: TEST_MODEL };
}
