import { z } from "zod";

/** Версия формата файлов. Меняется при несовместимых изменениях схемы. */
export const SCHEMA_VERSION = 1 as const;
export const SchemaVersion = z.literal(SCHEMA_VERSION);

/** Slug: латиница, цифры, дефис. Используется в именах папок и файлов. */
export const Slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "slug: только a-z, 0-9 и дефис");

/** Номер шага в подтеме, он же имя файла: "01", "02", … */
export const StepId = z.string().regex(/^\d{2}$/, "id шага: две цифры, например 01");

/**
 * Markdown. Поддерживается GFM и формулы KaTeX: `$…$` в строке, `$$…$$` блоком.
 * HTML внутри markdown не рендерится.
 */
export const Markdown = z.string().min(1);

/** id своей карточки повторения курса (cards.json): `x-<8 hex>` — не пересекается с id вопросов квиза. */
export const CardId = z.string().regex(/^x-[0-9a-f]{8}$/, "id карточки: x-<8 hex>");

export const IsoDateTime = z.iso.datetime({ offset: true });

/** Диапазон строк [с, по], нумерация с 1, обе границы включительно. */
export const LineRange = z
  .tuple([z.number().int().min(1), z.number().int().min(1)])
  .refine(([a, b]) => a <= b, "начало диапазона строк больше конца");

/** Откуда взят материал. Показывается на слайде как «Источник: …». */
export const Source = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("web"),
    label: z.string(),
    url: z.url(),
  }),
  z.object({
    kind: z.literal("vault"),
    label: z.string(),
    /** Путь относительно корня vault, например `lectures/…/konspekt.md`. */
    path: z.string(),
  }),
  z.object({
    kind: z.literal("code"),
    label: z.string(),
    /** Путь относительно корня репозитория из `course.code`. */
    path: z.string(),
    lines: LineRange.optional(),
  }),
]);
export type Source = z.infer<typeof Source>;
