import { z } from "zod";
import { LineRange, Markdown, SchemaVersion, Slug, Source, StepId } from "./common.ts";

/* ================================================================
   Слайды
   ================================================================ */

const SlideBase = {
  /** Уникален в пределах шага. */
  id: Slug,
  /** Надпись над заголовком: «Главная идея», «Карта», … */
  kicker: z.string().optional(),
  title: z.string(),
  /**
   * Объяснение своими словами под заголовком, до схемы/кода/формулы: что мы смотрим,
   * зачем и что из этого следует. Главный текст слайда для code/diagram/formula.
   */
  lead: Markdown.optional(),
  /** Устарело: озвучки больше нет, плеер поле не показывает. Остаётся, чтобы старые шаги проходили валидацию. */
  narration: z.string().optional(),
  sources: z.array(Source).default([]),
};

/** Вопрос «угадай до объяснения». Ответ не оценивается, правильный вариант раскрывается позже. */
export const PretestSlide = z.object({
  ...SlideBase,
  kind: z.literal("pretest"),
  options: z.array(z.string()).min(2).max(6),
  answer: z.number().int().min(0),
  /** Показывается после выбора варианта. */
  afterNote: Markdown.optional(),
});

export const Card = z.object({
  title: z.string(),
  body: Markdown,
  /** Выделить карточку цветом акцента. */
  accent: z.boolean().default(false),
});

export const TextSlide = z.object({
  ...SlideBase,
  kind: z.literal("text"),
  body: Markdown,
  /** Карточки под текстом, например для сравнения. */
  cards: z.array(Card).max(4).optional(),
  /** Мостик к следующему слайду (плеер подписывает «Дальше»). */
  footer: Markdown.optional(),
});

export const DiagramSlide = z.object({
  ...SlideBase,
  kind: z.literal("diagram"),
  /** Исходник Mermaid. Цвета не задавать: тему подставляет плеер. */
  mermaid: z.string().min(1),
  caption: Markdown.optional(),
});

export const Annotation = z.object({
  lines: LineRange,
  title: z.string(),
  body: Markdown,
});

export const CodeSlide = z.object({
  ...SlideBase,
  kind: z.literal("code"),
  /** Имя файла над кодом. Для уроков по кодовой базе — путь в репозитории. */
  file: z.string().optional(),
  /** Язык для подсветки Shiki: rust, ts, go, python, … */
  lang: z.string(),
  code: z.string().min(1),
  annotations: z.array(Annotation).default([]),
});

/** Переменная интерактивного калькулятора под формулой. */
export const CalcVariable = z.object({
  /** Имя в выражении: латиница, например `x`. */
  name: z.string().regex(/^[a-zA-Z_]\w*$/),
  label: z.string(),
  min: z.number(),
  max: z.number(),
  step: z.number().positive().default(1),
  value: z.number(),
});

export const Calc = z.object({
  variables: z.array(CalcVariable).min(1).max(3),
  /** Арифметическое выражение над переменными: `+ - * / ^ ( )`, числа. */
  expression: z.string(),
  /** Как показать результат: `{result}` заменяется числом. */
  format: z.string().default("{result}"),
  hint: Markdown.optional(),
});

export const Term = z.object({
  name: z.string(),
  body: z.string(),
});

export const FormulaSlide = z.object({
  ...SlideBase,
  kind: z.literal("formula"),
  /** Формула в TeX, рендерится KaTeX в display-режиме. */
  tex: z.string().min(1),
  /** Расшифровка частей формулы. */
  terms: z.array(Term).max(6).default([]),
  calc: Calc.optional(),
  body: Markdown.optional(),
});

export const Slide = z.discriminatedUnion("kind", [
  PretestSlide,
  TextSlide,
  DiagramSlide,
  CodeSlide,
  FormulaSlide,
]);
export type Slide = z.infer<typeof Slide>;
export type SlideKind = Slide["kind"];

/* ================================================================
   Квиз
   ================================================================ */

/** Откуда пришёл вопрос, если он из прошлого шага (перемешивание и повторение). */
export const QuestionOrigin = z.object({
  subtopic: Slug,
  step: StepId,
  /** Подпись для плашки «↺ Шаг 1 · Модель аккаунтов». */
  label: z.string(),
});

const QuestionBase = {
  /** Уникален в пределах шага: q1, q2, … */
  id: z.string().regex(/^[a-z0-9-]+$/),
  prompt: Markdown,
  origin: QuestionOrigin.optional(),
};

export const McqQuestion = z.object({
  ...QuestionBase,
  type: z.literal("mcq"),
  options: z.array(z.string()).min(2).max(6),
  answer: z.number().int().min(0),
  /** Объяснение, почему верный ответ верный, а остальные — нет. */
  explain: Markdown,
});

export const OpenQuestion = z.object({
  ...QuestionBase,
  type: z.literal("open"),
  /** Эталонный ответ. */
  reference: Markdown,
  /** Критерии проверки: по ним сверяет себя ученик и проверяет /review. */
  rubric: z.array(z.string()).min(1).max(5),
});

export const Question = z.discriminatedUnion("type", [McqQuestion, OpenQuestion]);
export type Question = z.infer<typeof Question>;

/* ================================================================
   Шаг: `<подтема>/<id>.json`
   ================================================================ */

export const Step = z.object({
  schemaVersion: SchemaVersion,
  subtopic: Slug,
  id: StepId,
  title: z.string(),
  /** Чему научится ученик за шаг: 1–2 предложения. */
  goal: z.string(),
  estMinutes: z.number().int().positive(),
  slides: z.array(Slide).min(1),
  quiz: z.array(Question).min(1).max(5),
});
export type Step = z.infer<typeof Step>;
