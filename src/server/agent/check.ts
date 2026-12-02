/** Проверка открытого ответа в сессии повторения: промпт и разбор вердикта. */
import type { Grade, Question } from "../../schema/index.ts";

export function buildCheckPrompt(q: Extract<Question, { type: "open" }>, answer: string, context: string): string {
  return [
    "Проверь ответ ученика на вопрос для повторения. Ученик технарь, отвечает по памяти, коротко.",
    "",
    `Откуда вопрос: ${context}`,
    "",
    "Вопрос:",
    q.prompt,
    "",
    "Образцовый ответ:",
    q.reference,
    "",
    "Критерии (что должно прозвучать):",
    ...q.rubric.map((r, i) => `${i + 1}. ${r}`),
    "",
    "Ответ ученика:",
    ...answer
      .trim()
      .split("\n")
      .map((l) => `> ${l}`),
    "",
    "Оцени по смыслу, а не по формулировке: correct — все основные критерии выполнены (бонусные не",
    "обязательны); partial — главная мысль есть, но чего-то важного не хватает или есть неточность;",
    "wrong — главной мысли нет или она неверна.",
    "",
    "Формат ответа строго такой:",
    "ВЕРДИКТ: correct | partial | wrong",
    "",
    "Затем 1–3 предложения по-русски на «ты»: что верно, чего не хватило или где ошибка. Без вступлений.",
  ].join("\n");
}

/** Вердикт из первой строки ответа агента и текст разбора. */
export function parseCheck(text: string): { grade?: Grade; feedback: string } {
  const m = text.match(/ВЕРДИКТ:\s*(correct|partial|wrong)/i);
  const feedback = text.replace(/^[\s\S]*?ВЕРДИКТ:[^\n]*\n?/i, "").trim();
  return { grade: m?.[1]?.toLowerCase() as Grade | undefined, feedback: feedback || text.trim() };
}
