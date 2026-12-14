/**
 * Конспект курса: один markdown-файл `LEARNING_DIR/<курс>/konspekt.md`.
 * Каждый шаг — раздел между маркерами `<!-- step: <подтема>/<NN> -->` и `<!-- /step -->`.
 * Текст раздела пишет агент (режим answer, только чтение), файл собирает сервер:
 * разделы идут в порядке плана, повторная генерация заменяет раздел шага.
 */
import type { Course, Step } from "../../schema/index.ts";

export const KONSPEKT_FILE = "konspekt.md";

const SECTION = /<!-- step: ([a-z0-9-]+\/\d{2}) -->\n([\s\S]*?)\n<!-- \/step -->/g;

/** Ключи шагов, у которых уже есть раздел в конспекте. */
export function konspektSteps(md: string): string[] {
  return [...md.matchAll(SECTION)].map((m) => m[1] as string);
}

/** Порядок шагов по плану курса. */
function planOrder(course: Course): string[] {
  return course.subtopics.flatMap((sub) => sub.steps.map((s) => `${sub.id}/${s.id}`));
}

function header(course: Course, today: string): string {
  return [
    "---",
    "type: learning-konspekt",
    `course: ${course.id}`,
    `updated: ${today}`,
    "---",
    "",
    `# ${course.title} — конспект`,
    "",
    `> ${course.description}`,
    "> Разделы дописывает плеер agentic-studying по кнопке «В конспект» после шага.",
  ].join("\n");
}

/**
 * Вставить или заменить раздел шага. Существующий файл меняется точечно: правки ученика
 * вне маркеров сохраняются. Раздел шага заменяется на месте; новый встаёт перед первым
 * разделом, который идёт позже по плану, иначе — в конец. Новый файл получает шапку.
 */
export function upsertKonspekt(
  existing: string | undefined,
  course: Course,
  key: string,
  body: string,
  today: string,
): string {
  const block = `<!-- step: ${key} -->\n${body.trim()}\n<!-- /step -->`;
  if (!existing?.trim()) return `${header(course, today)}\n\n${block}\n`;

  const md = existing.replace(/^updated: .*$/m, `updated: ${today}`);
  const sections = [...md.matchAll(SECTION)];
  const same = sections.find((m) => m[1] === key);
  if (same && same.index !== undefined) {
    return md.slice(0, same.index) + block + md.slice(same.index + same[0].length);
  }
  const order = planOrder(course);
  const pos = order.indexOf(key);
  const later = sections.find((m) => {
    const i = order.indexOf(m[1] as string);
    return pos >= 0 && i > pos;
  });
  if (later && later.index !== undefined) {
    return `${md.slice(0, later.index)}${block}\n\n${md.slice(later.index)}`;
  }
  return `${md.trimEnd()}\n\n${block}\n`;
}

export function buildNotesPrompt(c: {
  course: Course;
  step: Step;
  stepFile: string;
  konspektFile: string;
  /** Заголовки шагов, уже записанных в конспект. */
  written: string[];
}): string {
  const key = `${c.step.subtopic}/${c.step.id}`;
  const sub = c.course.subtopics.find((s) => s.id === c.step.subtopic);
  return [
    `Ученик прошёл шаг курса «${c.course.title}» и хочет добавить его в свой конспект.`,
    "",
    `Шаг «${c.step.title}» (${key}${sub ? `, подтема «${sub.title}»` : ""}) — цель: ${c.step.goal}`,
    `Файл шага (слайды, озвучка, квиз, источники): ${c.stepFile}`,
    `Конспект курса: ${c.konspektFile}${c.written.length ? "" : " (пока пустой)"}`,
    ...(c.written.length
      ? ["Уже в конспекте:", ...c.written.map((t) => `- ${t}`), "Не повторяй их — ссылайся словами, если нужно."]
      : []),
    "",
    "Прочитай файл шага и напиши раздел конспекта по нему.",
    "",
    "Как писать:",
    `- первая строка — \`## ${c.step.title}\`; дальше Markdown, по-русски;`,
    "- это конспект для повторения, а не пересказ слайдов: главные мысли, механизм, ключевые",
    "  определения, короткий пример (код, команда, формула `$…$`), типичные ошибки;",
    "- 150–400 слов; подзаголовки `###` и списки — по делу; без воды и вступлений;",
    "- в конце строка «Источники:» со ссылками из шага (web — markdown-ссылкой, локальные файлы — относительной ссылкой от конспекта);",
    "- выведи только сам раздел, без пояснений о том, что ты делал.",
  ].join("\n");
}
