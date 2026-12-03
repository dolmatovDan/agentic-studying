/**
 * Чистые функции изменения прогресса. Без ввода-вывода: на вход — текущий Progress,
 * шаг и момент времени, на выход — новый Progress или ошибка. Запись на диск — в progress-store.ts.
 */

import { z } from "zod";
import type { LearnerQuestionInput, QuizSubmission, SelfRubricPatch, StepProgressPatch } from "../lib/api.ts";
import { Confidence, type Progress, type Question, type Step, StepKey } from "../schema/index.ts";
import { AttachmentName, MAX_IMAGES } from "./attachments.ts";

/* ================================================================
   Тела запросов. Формы — из src/lib/api.ts, здесь только проверка.
   ================================================================ */

const Index = z.number().int().min(0);

export const StepProgressPatchBody = z.strictObject({
  slide: Index.optional(),
  pretest: z.record(z.string(), Index).optional(),
}) satisfies z.ZodType<StepProgressPatch>;

export const QuizSubmissionBody = z.strictObject({
  answers: z
    .array(
      z.strictObject({
        question: z.string(),
        answer: z.union([Index, z.string()]),
        confidence: Confidence,
      }),
    )
    .min(1),
}) satisfies z.ZodType<QuizSubmission>;

export const SelfRubricPatchBody = z.strictObject({
  selfRubric: z.array(Index),
}) satisfies z.ZodType<SelfRubricPatch>;

export const LearnerQuestionBody = z.strictObject({
  step: StepKey,
  slide: z.number().int().min(0).optional(),
  text: z.string().trim().min(1, "пустой вопрос"),
  quote: z.string().trim().min(1).max(2000).optional(),
  images: z.array(AttachmentName).max(MAX_IMAGES).optional(),
}) satisfies z.ZodType<LearnerQuestionInput>;

/* ================================================================
   Ошибки
   ================================================================ */

/** Запрос корректен по форме, но не сходится с уроком или прогрессом. Сервер отвечает 422 (или 404). */
export class ProgressError extends Error {
  constructor(
    readonly status: 404 | 422,
    message: string,
  ) {
    super(message);
  }
}

/* ================================================================
   Даты
   ================================================================ */

/** Локальная дата YYYY-MM-DD через `days` дней от `now`. */
export function localDate(now: Date, days = 0): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/* ================================================================
   Изменения
   ================================================================ */

export const stepKey = (step: Pick<Step, "subtopic" | "id">) => `${step.subtopic}/${step.id}`;
export const questionKey = (step: Pick<Step, "subtopic" | "id">, questionId: string) =>
  `${stepKey(step)}/${questionId}`;

/** Запись о шаге: существующая или новая со status "in_progress". */
function ensureStep(progress: Progress, key: string, now: Date) {
  return progress.steps[key] ?? { status: "in_progress" as const, slide: 0, pretest: {}, startedAt: now.toISOString() };
}

export function applyStepPatch(progress: Progress, step: Step, patch: StepProgressPatch, now: Date): Progress {
  if (patch.slide !== undefined && patch.slide >= step.slides.length) {
    throw new ProgressError(422, `слайда ${patch.slide} нет: в шаге ${step.slides.length} слайдов`);
  }
  for (const [slideId, option] of Object.entries(patch.pretest ?? {})) {
    const slide = step.slides.find((s) => s.id === slideId);
    if (slide?.kind !== "pretest") throw new ProgressError(422, `pretest-слайда «${slideId}» нет в шаге`);
    if (option >= slide.options.length) throw new ProgressError(422, `у «${slideId}» нет варианта ${option}`);
  }
  const key = stepKey(step);
  const current = ensureStep(progress, key, now);
  return {
    ...progress,
    steps: {
      ...progress.steps,
      [key]: {
        ...current,
        ...(patch.slide !== undefined && { slide: patch.slide }),
        pretest: { ...current.pretest, ...patch.pretest },
      },
    },
  };
}

function checkAnswer(q: Question, answer: number | string): "correct" | "wrong" | "pending" {
  if (q.type === "mcq") {
    if (typeof answer !== "number") throw new ProgressError(422, `${q.id}: ответ на тестовый вопрос — номер варианта`);
    if (answer >= q.options.length) throw new ProgressError(422, `${q.id}: нет варианта ${answer}`);
    return answer === q.answer ? "correct" : "wrong";
  }
  if (typeof answer !== "string" || !answer.trim()) throw new ProgressError(422, `${q.id}: нужен текстовый ответ`);
  return "pending";
}

/**
 * Сдача квиза: попытки на каждый вопрос, шаг → done, обновление очереди повторения.
 * Очередь: неверный mcq — в очередь (или сброс интервала) с due = завтра; верный ответ на вопрос,
 * который уже в очереди, — удваивает интервал. Открытые вопросы ставит в очередь /review.
 */
export function applyQuizSubmission(progress: Progress, step: Step, body: QuizSubmission, now: Date): Progress {
  const byId = new Map(step.quiz.map((q) => [q.id, q]));
  const seen = new Set<string>();
  for (const a of body.answers) {
    if (!byId.has(a.question)) throw new ProgressError(422, `вопроса «${a.question}» нет в шаге`);
    if (seen.has(a.question)) throw new ProgressError(422, `на вопрос «${a.question}» два ответа`);
    seen.add(a.question);
  }
  const missing = step.quiz.filter((q) => !seen.has(q.id)).map((q) => q.id);
  if (missing.length) throw new ProgressError(422, `нет ответов на вопросы: ${missing.join(", ")}`);

  const at = now.toISOString();
  const queue = [...progress.reviewQueue];
  const attempts = body.answers.map((a) => {
    // biome-ignore lint/style/noNonNullAssertion: проверено выше
    const q = byId.get(a.question)!;
    const key = questionKey(step, q.id);
    const result = checkAnswer(q, typeof a.answer === "string" ? a.answer.trim() : a.answer);
    const i = queue.findIndex((r) => r.question === key);
    if (result === "wrong") {
      const item = {
        question: key,
        reason: a.confidence === "sure" ? ("sure_wrong" as const) : ("wrong" as const),
        due: localDate(now, 1),
        intervalDays: 1,
      };
      if (i === -1) queue.push(item);
      else queue[i] = item;
    } else if (result === "correct" && i !== -1) {
      // biome-ignore lint/style/noNonNullAssertion: i !== -1
      const item = queue[i]!;
      const intervalDays = item.intervalDays * 2;
      queue[i] = { ...item, intervalDays, due: localDate(now, intervalDays) };
    }
    return {
      question: key,
      at,
      answer: typeof a.answer === "string" ? a.answer.trim() : a.answer,
      confidence: a.confidence,
      result,
      source: "quiz" as const,
    };
  });

  const key = stepKey(step);
  return {
    ...progress,
    steps: { ...progress.steps, [key]: { ...ensureStep(progress, key, now), status: "done", completedAt: at } },
    attempts: [...progress.attempts, ...attempts],
    reviewQueue: queue,
  };
}

/** Индекс попытки и шаг, к которому относится её вопрос, — чтобы проверить rubric. */
export function attemptStepKey(
  progress: Progress,
  index: number,
): { subtopic: string; step: string; question: string } {
  const attempt = progress.attempts[index];
  if (!attempt) throw new ProgressError(404, `попытки ${index} нет`);
  const [subtopic = "", step = "", question = ""] = attempt.question.split("/");
  return { subtopic, step, question };
}

export function applySelfRubric(progress: Progress, index: number, step: Step, body: SelfRubricPatch): Progress {
  const { question } = attemptStepKey(progress, index);
  const q = step.quiz.find((x) => x.id === question);
  if (!q) throw new ProgressError(422, `вопроса «${question}» больше нет в шаге`);
  if (q.type !== "open") throw new ProgressError(422, "rubric есть только у открытых вопросов");
  const bad = body.selfRubric.filter((i) => i >= q.rubric.length);
  if (bad.length) throw new ProgressError(422, `нет пунктов rubric: ${bad.join(", ")}`);
  const selfRubric = [...new Set(body.selfRubric)].sort((a, b) => a - b);
  const attempts = progress.attempts.map((a, i) => (i === index ? { ...a, selfRubric } : a));
  return { ...progress, attempts };
}

export function applyLearnerQuestion(progress: Progress, body: LearnerQuestionInput, now: Date): Progress {
  return {
    ...progress,
    questions: [
      ...progress.questions,
      {
        step: body.step,
        ...(body.slide === undefined ? {} : { slide: body.slide }),
        text: body.text.trim(),
        ...(body.quote?.trim() ? { quote: body.quote.trim() } : {}),
        ...(body.images?.length ? { images: body.images } : {}),
        at: now.toISOString(),
      },
    ],
  };
}
