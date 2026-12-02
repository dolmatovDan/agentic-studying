/**
 * Поддержка скила /review.
 *
 *   npm run -s review:pending -- <папка курса> [<папка курса> …]
 *     Что ждёт проверки: открытые ответы (pending) и вопросы ученика без ответа.
 *     Печатает markdown с индексами — их и надо указывать в результатах.
 *
 *   npm run -s review:apply -- <папка курса> <results.json>
 *     Применить результаты (формат — ReviewResults в src/server/review.ts):
 *     проверки → attempts[].review, очередь повторения, ответы → questions[].answer.
 *     Пишет progress.json атомарно, после записи прогоняет валидатор курса.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { Course, Progress, Step } from "../src/schema/index.ts";
import { applyReview, ReviewResults } from "../src/server/review.ts";
import { validateCourseDir } from "./validate.ts";

function load(dir: string) {
  const course = Course.parse(JSON.parse(readFileSync(join(dir, "course.json"), "utf8")));
  const pf = join(dir, "progress.json");
  const progress = existsSync(pf)
    ? Progress.parse(JSON.parse(readFileSync(pf, "utf8")))
    : Progress.parse({ schemaVersion: 1, course: course.id });
  const cache = new Map<string, Step | undefined>();
  const step = (key: string) => {
    if (!cache.has(key)) {
      const [sub, st] = key.split("/");
      const f = join(dir, sub ?? "", `${st}.json`);
      cache.set(key, existsSync(f) ? Step.parse(JSON.parse(readFileSync(f, "utf8"))) : undefined);
    }
    return cache.get(key);
  };
  return { course, progress, step };
}

const quote = (s: string) =>
  s
    .trim()
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n");

export function pending(dir: string): string {
  const { course, progress, step } = load(dir);
  const out: string[] = [`# ${course.title} (\`${dir}\`)`, ""];
  if (course.goals.length) out.push(`Цели курса: ${course.goals.map((g) => `«${g}»`).join("; ")}`, "");

  const grades = progress.attempts.map((a, i) => ({ a, i })).filter(({ a }) => a.result === "pending");
  out.push(`## Открытые ответы на проверку: ${grades.length}`, "");
  for (const { a, i } of grades) {
    const [sub, st, qid] = a.question.split("/");
    const s = step(`${sub}/${st}`);
    const q = s?.quiz.find((x) => x.id === qid);
    out.push(`### attempt ${i} — \`${a.question}\``);
    if (!s || !q || q.type !== "open") {
      out.push("Вопрос не найден в шаге — пропусти.", "");
      continue;
    }
    out.push(
      `Шаг «${s.title}» — цель шага: ${s.goal}`,
      "",
      "Вопрос:",
      quote(q.prompt),
      "",
      "Эталон:",
      quote(q.reference),
      "",
    );
    out.push("Критерии (rubric):");
    for (const [j, r] of q.rubric.entries()) out.push(`${j}. ${r}`);
    out.push("", `Ответ ученика (уверенность: ${a.confidence}, ${a.at}):`, quote(String(a.answer) || "(пусто)"));
    if (a.selfRubric?.length) out.push(`Сам отметил пункты: ${a.selfRubric.join(", ")}`);
    out.push("");
  }

  const qs = progress.questions.map((q, i) => ({ q, i })).filter(({ q }) => !q.answer);
  out.push(`## Вопросы ученика без ответа: ${qs.length}`, "");
  for (const { q, i } of qs) {
    const s = step(q.step);
    out.push(`### question ${i} — шаг \`${q.step}\`${s ? ` «${s.title}»` : ""}`);
    if (s) {
      out.push(`Цель шага: ${s.goal}`);
      const srcs = [...new Set(s.slides.flatMap((sl) => sl.sources.map((x) => ("url" in x ? x.url : x.path))))];
      if (srcs.length) out.push(`Источники шага: ${srcs.join(", ")}`);
    }
    out.push("", quote(q.text), "");
  }
  if (!grades.length && !qs.length) out.push("Проверять нечего.");
  return out.join("\n");
}

export function apply(dir: string, resultsFile: string, now = new Date()): string {
  const results = ReviewResults.parse(JSON.parse(readFileSync(resultsFile, "utf8")));
  // Читаем прогресс непосредственно перед записью, чтобы не затереть свежие изменения плеера.
  const { progress, step } = load(dir);
  const next = Progress.parse(applyReview(progress, step, results, now));
  const pf = join(dir, "progress.json");
  const tmp = `${pf}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`);
  renameSync(tmp, pf);

  const v = validateCourseDir(dir);
  const verdicts = results.grades.map((g) => g.verdict);
  const count = (x: string) => verdicts.filter((v) => v === x).length;
  return [
    `✓ ${basename(dir)}: проверено ответов ${results.grades.length} (верно ${count("correct")}, частично ${count("partial")}, неверно ${count("wrong")}), отвечено вопросов ${results.answers.length}`,
    `  в очереди повторения: ${next.reviewQueue.length}`,
    v.errors.length
      ? `✗ валидатор: ${v.errors.map((e) => `${e.file} › ${e.where}: ${e.msg}`).join("; ")}`
      : "  валидатор: ок",
  ].join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [cmd, ...args] = process.argv.slice(2);
  try {
    if (cmd === "pending" && args.length) console.log(args.map(pending).join("\n\n---\n\n"));
    else if (cmd === "apply" && args.length === 2) console.log(apply(args[0] as string, args[1] as string));
    else {
      console.error(
        "Использование:\n  review:pending -- <папка курса> […]\n  review:apply -- <папка курса> <results.json>",
      );
      process.exit(2);
    }
  } catch (e) {
    console.error(`✗ ${(e as Error).message}`);
    process.exit(1);
  }
}
