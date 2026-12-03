/**
 * «Объясни сам» (метод Фейнмана, задача `explain`): ученик объясняет главную идею шага своими
 * словами, агент (только чтение) отвечает в строгом формате — что верно, какие пробелы и 0–2
 * карточки повторения на пробелы. Сервер разбирает ответ и пишет отзыв в прогресс, карточки — в cards.json.
 */
import type { Course, Slide, Step } from "../../schema/index.ts";
import { CARD_FORMAT, type CardDraft, extractCards } from "../cards.ts";

export type ExplainContext = {
  course: Course;
  step: Step;
  /** Абсолютный путь к файлу шага. */
  stepFile: string;
  text: string;
};

const MAX_SLIDE_CHARS = 1500;

/** Текст слайда для промпта: то, что ученик читал (без схем и кода целиком). */
function slideText(s: Slide): string {
  const parts: (string | undefined)[] = [s.lead];
  if (s.kind === "text") parts.push(s.body, ...(s.cards ?? []).map((c) => `${c.title}: ${c.body}`), s.footer);
  if (s.kind === "diagram") parts.push(s.caption);
  if (s.kind === "code") parts.push(...s.annotations.map((a) => `${a.title}: ${a.body}`));
  if (s.kind === "formula") parts.push(`$$${s.tex}$$`, ...s.terms.map((t) => `${t.name} — ${t.body}`), s.body);
  if (s.kind === "pretest") parts.push(s.afterNote);
  const text = parts.filter(Boolean).join("\n").trim();
  return text.length > MAX_SLIDE_CHARS ? `${text.slice(0, MAX_SLIDE_CHARS)}…` : text;
}

export function buildExplainPrompt(c: ExplainContext): string {
  const out = [
    "Ученик прошёл шаг урока и объясняет его главную идею своими словами (метод Фейнмана).",
    "Твоя задача — честно разобрать объяснение: что верно и где пробелы или неточности.",
    "",
    `Курс «${c.course.title}»: ${c.course.description}`,
    `Шаг «${c.step.title}» — цель шага: ${c.step.goal}`,
    `Файл шага (все слайды, квиз, источники) — открой, если нужно уточнить: ${c.stepFile}`,
    "",
    "Слайды шага:",
  ];
  c.step.slides.forEach((s, i) => {
    out.push("", `### ${i + 1}. ${s.title}`);
    const t = slideText(s);
    if (t) out.push(t);
  });
  out.push(
    "",
    "Объяснение ученика:",
    ...c.text
      .trim()
      .split("\n")
      .map((l) => `> ${l}`),
    "",
    "Как отвечать: по-русски, на «ты», коротко и конкретно. Оценивай по смыслу, а не по формулировке;",
    "мерило — цель шага и слайды, а не всё, что ты знаешь по теме. Не пересказывай урок целиком.",
    "",
    "Формат ответа строго такой:",
    "## Верно",
    "1–4 пункта: что в объяснении правильно и точно.",
    "## Пробелы",
    "Конкретно: чего не хватает для главной идеи шага, что неточно или неверно и как правильно.",
    "Если пробелов нет — так и напиши одной строкой.",
    "",
    "Затем 0–2 карточки повторения — по одной на самый важный пробел (нет пробелов — нет карточек).",
    "Каждая — блок строго в таком формате (без markdown-обёрток):",
    ...CARD_FORMAT,
    "Без вступлений и без текста вне этого формата.",
  );
  return out.join("\n");
}

export type ExplainFeedback = { correct: string; gaps: string; cards: CardDraft[] };

const VERNO = /^#{1,4}\s*Верно\s*:?\s*$/im;
const GAPS = /^#{1,4}\s*Пробел[^\n]*$/im;

/** Разбор ответа агента. Нет разделов «Верно» и «Пробелы» — ошибка (объяснение уже сохранено). */
export function parseExplain(text: string): ExplainFeedback {
  const { text: rest, cards } = extractCards(text, 2);
  const v = rest.match(VERNO);
  const g = rest.match(GAPS);
  if (v?.index === undefined || g?.index === undefined || g.index < v.index) {
    throw new Error("агент ответил не в формате: нет разделов «Верно» и «Пробелы»");
  }
  const correct = rest.slice(v.index + v[0].length, g.index).trim();
  const gaps = rest.slice(g.index + g[0].length).trim();
  return { correct: correct || "—", gaps: gaps || "—", cards };
}
