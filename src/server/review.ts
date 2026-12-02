/**
 * Результаты /review: проверка открытых ответов и ответы на вопросы ученика.
 * Применяются к progress.json чистой функцией `applyReview` (её вызывает
 * `scripts/review.ts apply`). Правила очереди повторения — те же, что у сервера
 * для тестовых вопросов (см. `applyQuizSubmission` в progress.ts).
 */
import { z } from "zod";
import { Markdown, type Progress, type Step } from "../schema/index.ts";
import { localDate, ProgressError } from "./progress.ts";

export const ReviewResults = z.strictObject({
  /** Проверки открытых ответов. `attempt` — индекс в progress.attempts. */
  grades: z
    .array(
      z.strictObject({
        attempt: z.number().int().min(0),
        verdict: z.enum(["correct", "partial", "wrong"]),
        /** Индексы выполненных пунктов rubric. */
        rubricMet: z.array(z.number().int().min(0)),
        feedback: Markdown,
      }),
    )
    .default([]),
  /** Ответы на вопросы ученика. `question` — индекс в progress.questions. */
  answers: z
    .array(
      z.strictObject({
        question: z.number().int().min(0),
        answer: Markdown,
      }),
    )
    .default([]),
});
export type ReviewResults = z.infer<typeof ReviewResults>;

/** Шаг по ключу `<подтема>/<NN>` — нужен, чтобы проверить вопрос и его rubric. */
export type StepLookup = (key: string) => Step | undefined;

export function applyReview(progress: Progress, steps: StepLookup, results: ReviewResults, now: Date): Progress {
  const at = now.toISOString();
  const attempts = [...progress.attempts];
  const queue = [...progress.reviewQueue];
  const questions = [...progress.questions];

  const seenAttempts = new Set<number>();
  for (const g of results.grades) {
    if (seenAttempts.has(g.attempt)) throw new ProgressError(422, `попытка ${g.attempt} проверена дважды`);
    seenAttempts.add(g.attempt);
    const a = attempts[g.attempt];
    if (!a) throw new ProgressError(422, `попытки ${g.attempt} нет`);
    if (a.result !== "pending") throw new ProgressError(422, `попытка ${g.attempt} уже проверена (${a.result})`);
    const [sub, st, qid] = a.question.split("/");
    const q = steps(`${sub}/${st}`)?.quiz.find((x) => x.id === qid);
    if (!q) throw new ProgressError(422, `попытка ${g.attempt}: вопрос ${a.question} не найден`);
    if (q.type !== "open") throw new ProgressError(422, `попытка ${g.attempt}: вопрос не открытый`);
    const bad = g.rubricMet.filter((i) => i >= q.rubric.length);
    if (bad.length) throw new ProgressError(422, `попытка ${g.attempt}: нет пунктов rubric ${bad.join(", ")}`);

    const rubricMet = [...new Set(g.rubricMet)].sort((x, y) => x - y);
    attempts[g.attempt] = {
      ...a,
      result: g.verdict,
      review: { verdict: g.verdict, rubricMet, feedback: g.feedback, at },
    };

    const i = queue.findIndex((r) => r.question === a.question);
    if (g.verdict === "correct") {
      if (i !== -1) {
        // biome-ignore lint/style/noNonNullAssertion: i !== -1
        const item = queue[i]!;
        const intervalDays = item.intervalDays * 2;
        queue[i] = { ...item, intervalDays, due: localDate(now, intervalDays) };
      }
    } else {
      const reason =
        g.verdict === "partial"
          ? ("partial" as const)
          : a.confidence === "sure"
            ? ("sure_wrong" as const)
            : ("wrong" as const);
      const item = { question: a.question, reason, due: localDate(now, 1), intervalDays: 1 };
      if (i === -1) queue.push(item);
      else queue[i] = item;
    }
  }

  const seenQuestions = new Set<number>();
  for (const r of results.answers) {
    if (seenQuestions.has(r.question)) throw new ProgressError(422, `на вопрос ${r.question} два ответа`);
    seenQuestions.add(r.question);
    const q = questions[r.question];
    if (!q) throw new ProgressError(422, `вопроса ученика ${r.question} нет`);
    if (q.answer) throw new ProgressError(422, `на вопрос ученика ${r.question} уже есть ответ`);
    questions[r.question] = { ...q, answer: r.answer, answeredAt: at };
  }

  return { ...progress, attempts, reviewQueue: queue, questions };
}
