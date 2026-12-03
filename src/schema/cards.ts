import { z } from "zod";
import { CardId, IsoDateTime, SchemaVersion, Slug } from "./common.ts";
import { StepKey } from "./progress.ts";
import { OpenQuestion } from "./step.ts";

/**
 * Свои карточки повторения курса: `learning/<курс>/cards.json`. Отдельно от квизов шагов —
 * шаги перегенерируются, карточки остаются. Делает их сервер из вопросов ученика (задача ask)
 * и из отзыва на объяснение «своими словами» (задача explain).
 */

export const CourseCard = z.object({
  id: CardId,
  /** Шаг, к которому относится карточка; ключ в очереди повторения — `<шаг>/<id>`. */
  step: StepKey,
  /** Откуда взялась: вопрос ученика (`at` вопроса) или объяснение своими словами (`at` объяснения). */
  from: z.object({ kind: z.enum(["question", "explanation"]), at: IsoDateTime }),
  /** Вопрос на понимание; `question.id` совпадает с `id` карточки. */
  question: OpenQuestion,
  createdAt: IsoDateTime,
});
export type CourseCard = z.infer<typeof CourseCard>;

export const CourseCards = z.object({
  schemaVersion: SchemaVersion,
  course: Slug,
  cards: z.array(CourseCard).default([]),
});
export type CourseCards = z.infer<typeof CourseCards>;
