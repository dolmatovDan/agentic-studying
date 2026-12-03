/**
 * Вопрос ученика по карточке повторения («почему так?») → промпт для агента в режиме «answer»
 * (только чтение). Агент видит карточку целиком (вопрос, варианты или эталон с критериями,
 * пояснение), ответ ученика и результат, прошлые реплики по этой карточке и источник:
 * для курса — шаг (файл шага, слайды, источники), для лекции — путь к конспекту.
 */
import type { Course, Grade, Question, Source, Step } from "../../schema/index.ts";

export type CardSource =
  | {
      kind: "course";
      course: Course;
      step: Step;
      /** Абсолютный путь к файлу шага. */
      stepFile: string;
      /** Папка vault (для путей источников vault). */
      vaultDir: string;
    }
  | { kind: "lecture"; lectureTitle: string /** Абсолютный путь к конспекту .md. */; path: string; section?: string };

export type AskCardContext = {
  question: Question;
  /** Индекс варианта (mcq) или текст ответа (open). */
  answer: number | string;
  /** Для open — самооценка или вердикт агента, если уже есть. */
  result?: Grade;
  source: CardSource;
  /** Прошлые вопросы и ответы по этой карточке в текущем показе. */
  history: { q: string; a: string }[];
  text: string;
};

const RESULT: Record<Grade, string> = { correct: "верно", partial: "частично", wrong: "неверно" };

const quoted = (t: string) =>
  t
    .trim()
    .split("\n")
    .map((l) => `> ${l}`);

function sourceLine(s: Source, vaultDir: string): string {
  if (s.kind === "web") return `- ${s.label}: ${s.url}`;
  if (s.kind === "vault") return `- ${s.label}: ${vaultDir}/${s.path}`;
  return `- ${s.label}: ${s.path}${s.lines ? ` (строки ${s.lines[0]}–${s.lines[1]})` : ""}`;
}

function sourceBlock(s: CardSource): string[] {
  if (s.kind === "lecture") {
    return [
      `Карточка — по конспекту лекции «${s.lectureTitle}»${s.section ? `, раздел «${s.section}»` : ""}.`,
      `Конспект (markdown, открой инструментом Read, если нужно): ${s.path}`,
    ];
  }
  const sources = [...new Map(s.step.slides.flatMap((sl) => sl.sources).map((x) => [JSON.stringify(x), x])).values()];
  const out = [
    `Карточка — из квиза курса «${s.course.title}»: ${s.course.description}`,
    `Шаг «${s.step.title}» — цель шага: ${s.step.goal}`,
    `Файл шага (все слайды, квиз, источники): ${s.stepFile}`,
    "Слайды шага:",
    ...s.step.slides.map((sl, i) => `  ${i + 1}. ${sl.title}`),
  ];
  if (sources.length) out.push("Источники:", ...sources.map((x) => sourceLine(x, s.vaultDir)));
  return out;
}

function cardBlock(c: AskCardContext): string[] {
  const q = c.question;
  const out = ["Вопрос карточки:", ...quoted(q.prompt), ""];
  if (q.type === "mcq") {
    out.push("Варианты:", ...q.options.map((o, i) => `${i + 1}. ${o}${i === q.answer ? "  ← верный" : ""}`));
    out.push("", "Пояснение к ответу (ученик его видел):", ...quoted(q.explain), "");
    const i = typeof c.answer === "number" ? c.answer : -1;
    out.push(`Ученик выбрал вариант ${i + 1}: ${q.options[i] ?? "?"} — ${i === q.answer ? "верно" : "неверно"}.`);
    return out;
  }
  out.push("Образцовый ответ (ученик его видел):", ...quoted(q.reference), "");
  out.push("Критерии (что должно прозвучать):", ...q.rubric.map((r, i) => `${i + 1}. ${r}`), "");
  out.push("Ответ ученика:", ...quoted(String(c.answer)));
  out.push(
    c.result ? `Оценка ответа: ${RESULT[c.result]}.` : "Ученик ещё не оценил свой ответ — сверяет его с эталоном.",
  );
  return out;
}

export function buildAskCardPrompt(c: AskCardContext): string {
  const out: string[] = [
    "Ученик повторяет материал карточками. Он ответил на карточку, увидел правильный ответ и задал вопрос. Ответь ему.",
    "",
    ...sourceBlock(c.source),
    "",
    ...cardBlock(c),
  ];
  if (c.history.length) {
    out.push("", "Раньше по этой карточке ученик спросил (продолжение разговора):");
    for (const h of c.history) out.push(`- В: ${h.q}`, `  О: ${h.a.replace(/\s+/g, " ").slice(0, 600)}`);
  }
  out.push(
    "",
    "Вопрос ученика:",
    ...quoted(c.text),
    "",
    "Как отвечать:",
    "- по-русски, на «ты», по существу: 1–3 коротких абзаца markdown; формулы `$…$`, короткий код в блоках — можно;",
    "- объясни именно то, о чём спрашивают: почему верный ответ верный, а выбранный или написанный — нет или не полностью;",
    "- опирайся на карточку и источник; если нужно — открой файл шага или конспект. Не уверен — скажи прямо;",
    "- выведи только сам ответ ученику, без вступлений о том, что ты читал или делал.",
  );
  return out.join("\n");
}
