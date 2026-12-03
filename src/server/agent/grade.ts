/**
 * Автопроверка открытых ответов квиза сразу после отправки (задача `grade`).
 * Один запрос на все ожидающие ответы шага; сервер применяет вердикты через applyReview —
 * как /review, но без ответов на вопросы ученика и без отчёта.
 */
import type { Question, Step } from "../../schema/index.ts";
import type { ReviewResults } from "../review.ts";

export type GradeItem = {
  /** Индекс попытки в progress.attempts. */
  attempt: number;
  question: Extract<Question, { type: "open" }>;
  answer: string;
};

export function buildGradePrompt(step: Step, items: GradeItem[]): string {
  const out = [
    "Проверь открытые ответы ученика на квиз шага. Ученик технарь, отвечает коротко, своими словами.",
    `Шаг «${step.title}» — цель: ${step.goal}`,
    "",
    "Оценивай по смыслу, а не по формулировке: correct — все основные критерии выполнены (бонусные",
    "не обязательны); partial — главная мысль есть, но чего-то важного не хватает или есть неточность;",
    "wrong — главной мысли нет или она неверна.",
  ];
  items.forEach((it, i) => {
    out.push(
      "",
      `## Ответ ${i + 1}`,
      "Вопрос:",
      it.question.prompt,
      "",
      "Образцовый ответ:",
      it.question.reference,
      "",
      "Критерии (номера с 1):",
      ...it.question.rubric.map((r, j) => `${j + 1}. ${r}`),
      "",
      "Ответ ученика:",
      ...it.answer
        .trim()
        .split("\n")
        .map((l) => `> ${l}`),
    );
  });
  out.push(
    "",
    "Формат ответа строго такой, для каждого ответа по порядку:",
    "## Ответ N",
    "ВЕРДИКТ: correct | partial | wrong",
    "КРИТЕРИИ: номера выполненных критериев через запятую (или «нет»)",
    "Затем 1–3 предложения по-русски на «ты»: что верно, чего не хватило или где ошибка.",
    "Без вступлений и без текста вне этого формата.",
  );
  return out.join("\n");
}

/** Разбор ответа агента в grades для applyReview. Ответ без вердикта — ошибка. */
export function parseGrade(text: string, items: GradeItem[]): ReviewResults["grades"] {
  const parts = text.split(/^##\s*Ответ\s+(\d+)\s*$/im);
  const byNum = new Map<number, string>();
  for (let i = 1; i < parts.length; i += 2) byNum.set(Number(parts[i]), parts[i + 1] ?? "");
  return items.map((it, i) => {
    const body = byNum.get(i + 1) ?? (items.length === 1 ? text : "");
    const verdict = body.match(/ВЕРДИКТ:\s*(correct|partial|wrong)/i)?.[1]?.toLowerCase();
    if (!verdict) throw new Error(`агент не дал вердикт для ответа ${i + 1}`);
    const crit = body.match(/КРИТЕРИИ:\s*([^\n]*)/i)?.[1] ?? "";
    const rubricMet = [...crit.matchAll(/\d+/g)]
      .map((m) => Number(m[0]) - 1)
      .filter((n) => n >= 0 && n < it.question.rubric.length);
    const feedback = body
      .replace(/ВЕРДИКТ:[^\n]*\n?/i, "")
      .replace(/КРИТЕРИИ:[^\n]*\n?/i, "")
      .trim();
    return {
      attempt: it.attempt,
      verdict: verdict as "correct" | "partial" | "wrong",
      rubricMet,
      feedback: feedback || "—",
    };
  });
}
