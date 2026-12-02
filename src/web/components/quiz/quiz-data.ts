/** Чистые помощники квиза: последняя попытка по вопросам шага и сводка разбора. */
import type { Attempt, Progress, Question, Step } from "../../../schema/index.ts";

export type ReviewedQuestion = {
  question: Question;
  /** Последняя попытка на этот вопрос и её индекс в `progress.attempts` (для setSelfRubric). */
  attempt?: Attempt;
  index: number;
};

export const questionKey = (step: Step, questionId: string) => `${step.subtopic}/${step.id}/${questionId}`;

/** Последняя попытка на каждый вопрос шага. index = -1, если попыток нет. */
export function lastAttempts(progress: Progress, step: Step): ReviewedQuestion[] {
  return step.quiz.map((question) => {
    const key = questionKey(step, question.id);
    const index = progress.attempts.findLastIndex((a) => a.question === key);
    return { question, attempt: progress.attempts[index], index };
  });
}

/** Шаг уже сдавали: есть попытки на его вопросы. */
export const hasAttempts = (progress: Progress, step: Step) => lastAttempts(progress, step).some((r) => r.attempt);

export type ReviewSummary = { mcqOk: number; mcqTotal: number; pending: number; sureWrong: number };

export function summarize(items: ReviewedQuestion[]): ReviewSummary {
  const s: ReviewSummary = { mcqOk: 0, mcqTotal: 0, pending: 0, sureWrong: 0 };
  for (const { question, attempt } of items) {
    if (!attempt) continue;
    if (question.type === "mcq") {
      s.mcqTotal++;
      if (attempt.result === "correct") s.mcqOk++;
    }
    if (attempt.result === "pending") s.pending++;
    if (attempt.result === "wrong" && attempt.confidence === "sure") s.sureWrong++;
  }
  return s;
}

/** «1 вопрос», «3 вопроса», «5 вопросов». */
export function plural(n: number, [one, few, many]: [string, string, string]) {
  const m10 = n % 10;
  const m100 = n % 100;
  const word = m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
  return `${n} ${word}`;
}
