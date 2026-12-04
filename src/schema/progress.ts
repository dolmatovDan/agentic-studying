import { z } from "zod";
import { CardId, IsoDateTime, Markdown, SchemaVersion, Slug } from "./common.ts";

/** Ключ шага: `<подтема>/<шаг>`, например `program-types/02`. */
export const StepKey = z.string().regex(/^[a-z0-9-]+\/\d{2}$/, "ключ шага: <подтема>/<NN>");
/** Ключ вопроса: `<подтема>/<шаг>/<вопрос>`, например `program-types/02/q1`. */
export const QuestionKey = z
  .string()
  .regex(/^[a-z0-9-]+\/\d{2}\/[a-z0-9-]+$/, "ключ вопроса: <подтема>/<NN>/<id>");

export const StepProgress = z.object({
  status: z.enum(["in_progress", "done"]),
  /** Последний открытый слайд (с 0), чтобы продолжить с того же места. */
  slide: z.number().int().min(0).default(0),
  /** Вариант, выбранный в pretest-слайдах: id слайда → индекс варианта. */
  pretest: z.record(z.string(), z.number().int().min(0)).default({}),
  startedAt: IsoDateTime,
  completedAt: IsoDateTime.optional(),
});

export const Confidence = z.enum(["sure", "unsure", "guess"]);
export type Confidence = z.infer<typeof Confidence>;

/** Проверка открытого ответа командой /review. */
export const ClaudeReview = z.object({
  verdict: z.enum(["correct", "partial", "wrong"]),
  /** Какие пункты rubric выполнены (индексы). */
  rubricMet: z.array(z.number().int().min(0)),
  feedback: Markdown,
  at: IsoDateTime,
});

/** Одна попытка ответа. Попытки не перезаписываются: повторение добавляет новые. */
export const Attempt = z.object({
  question: QuestionKey,
  at: IsoDateTime,
  /** Индекс варианта для mcq, текст для open. */
  answer: z.union([z.number().int().min(0), z.string()]),
  confidence: Confidence,
  /**
   * mcq проверяется сразу. open получает `pending`, пока его не проверит /review;
   * тогда результат берётся из `review.verdict`.
   */
  result: z.enum(["correct", "partial", "wrong", "pending"]),
  /** Пункты rubric, которые ученик отметил у себя сам. */
  selfRubric: z.array(z.number().int().min(0)).optional(),
  review: ClaudeReview.optional(),
  /**
   * Разбор ошибки «уверен, но ошибся» (задача агента `mistake`): где свернуло рассуждение
   * и контрпример, который ломает заблуждение. Пишется один раз, не перезаписывается.
   */
  mistake: z
    .object({
      text: Markdown,
      at: IsoDateTime,
    })
    .optional(),
  /**
   * Откуда попытка: `quiz` — квиз шага, `review` — сессия повторения, где ученик выбрал
   * уверенность. Без поля — записи до его появления или повторение без выбора уверенности
   * (там `confidence` — заглушка "unsure", для калибровки она не годится).
   */
  source: z.enum(["quiz", "review"]).optional(),
});

/** Вопрос ученика по шагу. Ответ дописывает /review. */
export const LearnerQuestion = z.object({
  step: StepKey,
  /** Индекс слайда, если вопрос задан со слайда (а не с экрана разбора). */
  slide: z.number().int().min(0).optional(),
  text: z.string().min(1),
  /** Фрагмент слайда, который ученик выделил и процитировал в вопросе. */
  quote: z.string().optional(),
  /** Картинки к вопросу: имена файлов в `learning/_attachments/<курс>/`. */
  images: z.array(z.string()).optional(),
  at: IsoDateTime,
  answer: Markdown.optional(),
  answeredAt: IsoDateTime.optional(),
  /** Карточка повторения, сделанная из этого вопроса по просьбе ученика (cards.json). */
  card: CardId.optional(),
});

/** Объяснение главной идеи шага своими словами (метод Фейнмана) и отзыв агента. */
export const Explanation = z.object({
  text: z.string().min(1),
  at: IsoDateTime,
  /** Отзыв агента; нет — агент ещё не ответил или не смог. */
  feedback: z
    .object({
      /** Что в объяснении верно. */
      correct: Markdown,
      /** Пробелы и неточности, конкретно. */
      gaps: Markdown,
      at: IsoDateTime,
    })
    .optional(),
  /** Карточки повторения на найденные пробелы (cards.json). */
  cards: z.array(CardId).default([]),
});
export type Explanation = z.infer<typeof Explanation>;

/** Карточка в очереди повторения. Интервал удваивается при верном ответе и сбрасывается при ошибке. */
export const ReviewItem = z.object({
  question: QuestionKey,
  /** question / explanation — новая своя карточка из вопроса ученика или из отзыва на объяснение. */
  reason: z.enum(["wrong", "sure_wrong", "partial", "scheduled", "question", "explanation"]),
  /** Дата, начиная с которой вопрос показывается снова (YYYY-MM-DD). */
  due: z.iso.date(),
  intervalDays: z.number().int().min(1),
});

/** `progress.json`: всё, что делал ученик. Пишут плеер и /review. */
export const Progress = z.object({
  schemaVersion: SchemaVersion,
  course: Slug,
  steps: z.record(StepKey, StepProgress).default({}),
  attempts: z.array(Attempt).default([]),
  questions: z.array(LearnerQuestion).default([]),
  reviewQueue: z.array(ReviewItem).default([]),
  /** Последнее объяснение шага своими словами: ключ шага → объяснение и отзыв. */
  explanations: z.record(StepKey, Explanation).default({}),
});
export type Progress = z.infer<typeof Progress>;
export type Attempt = z.infer<typeof Attempt>;
