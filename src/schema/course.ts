import { z } from "zod";
import { IsoDateTime, Markdown, SchemaVersion, Slug, Source, StepId } from "./common.ts";

/** Шаг в плане подтемы. Сам шаг (`<подтема>/<id>.json`) генерируется позже, по мере прохождения. */
export const StepOutline = z.object({
  id: StepId,
  title: z.string(),
  /** Что изучаем на шаге: 1–2 предложения. По нему генерируется содержимое шага. */
  summary: z.string(),
});

export const Subtopic = z.object({
  id: Slug,
  title: z.string(),
  summary: z.string(),
  steps: z.array(StepOutline).min(1),
  /** Материалы ученика к подтеме (презентация, статья…): по ним генерируются её шаги. */
  sources: z.array(Source).default([]),
});

/** Привязка курса к кодовой базе. Нужна, чтобы заметить, что код изменился после генерации. */
export const CodeRef = z.object({
  /** Абсолютный путь к репозиторию. */
  repo: z.string(),
  commit: z.string().regex(/^[0-9a-f]{7,40}$/),
});

/** `course.json`: план курса — подтемы и шаги. */
export const Course = z.object({
  schemaVersion: SchemaVersion,
  id: Slug,
  title: z.string(),
  description: Markdown,
  /** Язык контента, например "ru". */
  lang: z.string().default("ru"),
  createdAt: IsoDateTime,
  /**
   * Цели ученика: что он хочет понять и в каких вопросах разбираться
   * («уметь читать чужую программу на Anchor», «понимать, почему merge даёт конфликт»).
   * План курса строится так, чтобы покрыть каждую цель; шаги на них опираются.
   */
  goals: z.array(z.string().min(1)).default([]),
  /** Общие источники курса. У слайдов могут быть свои. */
  sources: z.array(Source).default([]),
  code: CodeRef.optional(),
  subtopics: z.array(Subtopic).min(1),
});
export type Course = z.infer<typeof Course>;
export type Subtopic = z.infer<typeof Subtopic>;
export type StepOutline = z.infer<typeof StepOutline>;
