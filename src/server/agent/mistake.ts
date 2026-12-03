/**
 * Разбор ошибки «уверен, но ошибся» (задача `mistake`): ученик был уверен и ответил неверно —
 * значит, в голове неверная модель. Агент (только чтение) по выбранному варианту или тексту
 * ответа называет заблуждение и даёт контрпример; сервер пишет разбор в саму попытку.
 * Один запрос на все такие попытки шага.
 */
import type { Progress, Question, Slide, Step } from "../../schema/index.ts";

export type MistakeItem = {
  /** Индекс попытки в progress.attempts. */
  attempt: number;
  question: Question;
  answer: number | string;
  /** Разбор проверки открытого ответа (grade или /review), если есть. */
  feedback?: string;
};

/**
 * Последняя попытка каждого вопроса шага, если она «уверен + неверно» и ещё без разбора.
 * Partial и непроверенные open не берём: open станет wrong только после проверки.
 */
export function mistakeItems(progress: Progress, step: Step): MistakeItem[] {
  const out: MistakeItem[] = [];
  for (const question of step.quiz) {
    const key = `${step.subtopic}/${step.id}/${question.id}`;
    const i = progress.attempts.findLastIndex((a) => a.question === key);
    const a = progress.attempts[i];
    if (a?.confidence !== "sure" || a.result !== "wrong" || a.mistake) continue;
    if ((question.type === "mcq") !== (typeof a.answer === "number")) continue;
    out.push({ attempt: i, question, answer: a.answer, feedback: a.review?.feedback });
  }
  return out;
}

const LETTERS = "ABCDEF";
const MAX_SLIDE = 600;

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max).trimEnd()}…` : s);

/** Слайд коротко: заголовок и главный текст — чтобы агент говорил в терминах урока. */
function slideBrief(s: Slide, n: number): string {
  const parts: string[] = [s.lead ?? ""];
  if (s.kind === "text") parts.push(s.body, ...(s.cards ?? []).map((c) => `${c.title}: ${c.body}`));
  if (s.kind === "diagram") parts.push(s.caption ?? "");
  if (s.kind === "code") parts.push(`${s.file ? `${s.file}\n` : ""}${s.code}`);
  if (s.kind === "formula") parts.push(s.tex, ...s.terms.map((t) => `${t.name} — ${t.body}`), s.body ?? "");
  if (s.kind === "pretest") parts.push(s.options.map((o, i) => `${LETTERS[i]}. ${o}`).join("; "), s.afterNote ?? "");
  const text = clip(parts.filter(Boolean).join("\n").trim(), MAX_SLIDE);
  return `### ${n}. ${s.title}${text ? `\n${text}` : ""}`;
}

const quote = (text: string) =>
  text
    .trim()
    .split("\n")
    .map((l) => `> ${l}`);

export function buildMistakePrompt(step: Step, items: MistakeItem[]): string {
  const out = [
    "Ученик ответил на вопросы квиза, отметил «уверен» — и ошибся. Значит, у него в голове неверная",
    "модель, и простого эталона мало. Для каждого такого ответа разбери, где именно его рассуждение",
    "свернуло не туда: исходя из выбранного варианта или текста ответа — какое заблуждение за этим стоит.",
    "Затем дай короткий контрпример или мысленный эксперимент, который это заблуждение ломает.",
    "",
    `Шаг «${step.title}» — цель: ${step.goal}`,
    "",
    "Слайды шага (коротко, говори в их терминах):",
    ...step.slides.map((s, i) => slideBrief(s, i + 1)),
  ];
  items.forEach((it, i) => {
    const q = it.question;
    out.push("", `## Ответ ${i + 1}`, "Вопрос:", q.prompt, "");
    if (q.type === "mcq") {
      const chosen = typeof it.answer === "number" ? it.answer : -1;
      out.push(
        "Варианты:",
        ...q.options.map(
          (o, j) =>
            `${LETTERS[j] ?? j + 1}. ${o}${j === q.answer ? " — верный" : ""}${j === chosen ? " — выбрал ученик" : ""}`,
        ),
        "",
        "Объяснение из урока:",
        q.explain,
      );
    } else {
      out.push(
        "Образцовый ответ:",
        q.reference,
        "",
        "Критерии:",
        ...q.rubric.map((r, j) => `${j + 1}. ${r}`),
        "",
        "Ответ ученика:",
        ...quote(String(it.answer)),
      );
      if (it.feedback) out.push("", "Вердикт проверки (wrong):", ...quote(it.feedback));
    }
  });
  out.push(
    "",
    "Формат ответа строго такой, для каждого ответа по порядку:",
    "## Ответ N",
    "Затем 3–6 предложений по-русски на «ты»: какое заблуждение стоит за ответом и где рассуждение",
    "свернуло не туда; потом контрпример или мысленный эксперимент, который его ломает. Не пересказывай",
    "эталон и объяснение — ученик их уже видит. Если тема кодовая, можно маленький фрагмент кода (до 8 строк).",
    "Без вступлений и без текста вне этого формата.",
  );
  return out.join("\n");
}

/** Разбор ответа агента: текст для каждой попытки. Пустой разбор — ошибка. */
export function parseMistake(text: string, items: MistakeItem[]): { attempt: number; text: string }[] {
  const parts = text.split(/^##\s*Ответ\s+(\d+)\s*$/im);
  const byNum = new Map<number, string>();
  for (let i = 1; i < parts.length; i += 2) byNum.set(Number(parts[i]), parts[i + 1] ?? "");
  return items.map((it, i) => {
    const body = (byNum.get(i + 1) ?? (items.length === 1 && parts.length === 1 ? text : "")).trim();
    if (!body) throw new Error(`агент не разобрал ответ ${i + 1}`);
    return { attempt: it.attempt, text: body };
  });
}
