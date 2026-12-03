/**
 * Проверка папки курса: схема каждого файла + связи между файлами.
 *
 *   npm run validate -- <папка курса> [<папка курса> …]
 *
 * Код выхода 1, если есть ошибки. Сообщения рассчитаны на то, что их читает
 * агент, сгенерировавший урок, и сам исправляет файл.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative } from "node:path";
import type { z } from "zod";
import { compile } from "../src/lib/calc.ts";
import { Course, CourseCards, Progress, type Question, Step } from "../src/schema/index.ts";

type Issue = { file: string; where: string; msg: string };

export function validateCourseDir(dir: string) {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const err = (file: string, where: string, msg: string) => errors.push({ file, where, msg });
  const warn = (file: string, where: string, msg: string) => warnings.push({ file, where, msg });

  const read = <T extends z.ZodType>(file: string, schema: T): z.infer<T> | undefined => {
    let raw: unknown;
    try {
      raw = JSON.parse(readFileSync(join(dir, file), "utf8"));
    } catch (e) {
      err(file, "", `не читается как JSON: ${(e as Error).message}`);
      return undefined;
    }
    const res = schema.safeParse(raw);
    if (!res.success) {
      for (const iss of res.error.issues) err(file, iss.path.join("."), iss.message);
      return undefined;
    }
    return res.data;
  };

  // ---------- course.json ----------
  if (!existsSync(join(dir, "course.json"))) {
    err("course.json", "", "файл не найден");
    return { errors, warnings, generated: 0, planned: 0 };
  }
  const course = read("course.json", Course);
  if (!course) return { errors, warnings, generated: 0, planned: 0 };

  if (course.id !== basename(dir))
    warn("course.json", "id", `id «${course.id}» не совпадает с именем папки «${basename(dir)}»`);

  const outline = new Map<string, Set<string>>();
  course.subtopics.forEach((s, si) => {
    if (outline.has(s.id)) err("course.json", `subtopics.${si}.id`, `повторяется id подтемы «${s.id}»`);
    const ids = new Set<string>();
    s.steps.forEach((st, i) => {
      if (ids.has(st.id)) err("course.json", `subtopics.${si}.steps.${i}.id`, `повторяется id шага «${st.id}»`);
      ids.add(st.id);
    });
    outline.set(s.id, ids);
  });

  // ---------- шаги ----------
  const steps = new Map<string, Map<string, Question>>(); // "sub/NN" → вопросы
  let planned = 0;
  for (const s of course.subtopics) {
    planned += s.steps.length;
    const subDir = join(dir, s.id);
    if (!existsSync(subDir)) continue;
    for (const name of readdirSync(subDir)) {
      const file = `${s.id}/${name}`;
      if (!/^\d{2}\.json$/.test(name)) {
        warn(file, "", "лишний файл: в папке подтемы ожидаются только NN.json");
        continue;
      }
      const step = read(file, Step);
      if (!step) continue;
      const id = name.slice(0, 2);
      if (step.subtopic !== s.id) err(file, "subtopic", `ожидалось «${s.id}» (по имени папки)`);
      if (step.id !== id) err(file, "id", `ожидалось «${id}» (по имени файла)`);
      if (!outline.get(s.id)?.has(step.id)) err(file, "id", `шага ${step.id} нет в плане подтемы в course.json`);
      checkStep(file, step, outline, err, warn);
      steps.set(`${s.id}/${step.id}`, new Map(step.quiz.map((q) => [q.id, q])));
    }
  }
  for (const name of readdirSync(dir)) {
    if (["course.json", "progress.json", "cards.json", "konspekt.md"].includes(name) || name.startsWith(".")) continue;
    if (!outline.has(name) || !statSync(join(dir, name)).isDirectory())
      warn(name, "", "не относится ни к одной подтеме курса");
  }

  // ---------- cards.json: свои карточки повторения ----------
  const cards = new Map<string, Question>(); // "sub/NN/x-…" → вопрос
  if (existsSync(join(dir, "cards.json"))) {
    const cc = read("cards.json", CourseCards);
    if (cc) {
      if (cc.course !== course.id) err("cards.json", "course", `ожидалось «${course.id}»`);
      cc.cards.forEach((c, i) => {
        const [sub, st] = c.step.split("/");
        if (!outline.get(sub as string)?.has(st as string))
          err("cards.json", `cards.${i}.step`, "такого шага нет в плане");
        if (c.question.id !== c.id) err("cards.json", `cards.${i}.question.id`, `ожидалось «${c.id}»`);
        const key = `${c.step}/${c.id}`;
        if (cards.has(key)) err("cards.json", `cards.${i}.id`, `повторяется id карточки «${c.id}»`);
        cards.set(key, c.question);
      });
    }
  }

  // ---------- progress.json ----------
  if (existsSync(join(dir, "progress.json"))) {
    const p = read("progress.json", Progress);
    if (p) {
      if (p.course !== course.id) err("progress.json", "course", `ожидалось «${course.id}»`);
      for (const key of Object.keys(p.steps)) {
        const [sub, st] = key.split("/");
        if (!outline.get(sub as string)?.has(st as string))
          err("progress.json", `steps.${key}`, "такого шага нет в плане");
      }
      const findQ = (key: string) => {
        const [sub, st, q] = key.split("/");
        return steps.get(`${sub}/${st}`)?.get(q as string) ?? cards.get(key);
      };
      p.attempts.forEach((a, i) => {
        const where = `attempts.${i}`;
        const q = findQ(a.question);
        if (!q) {
          err("progress.json", where, `вопрос ${a.question} не найден в сгенерированных шагах`);
          return;
        }
        if (q.type === "mcq" && typeof a.answer !== "number")
          err("progress.json", where, "для mcq ответ — индекс варианта");
        if (q.type === "mcq" && typeof a.answer === "number" && a.answer >= q.options.length)
          err("progress.json", where, "индекс ответа за пределами вариантов");
        if (q.type === "open" && typeof a.answer !== "string") err("progress.json", where, "для open ответ — текст");
        if (q.type === "mcq" && a.result !== (a.answer === q.answer ? "correct" : "wrong"))
          err("progress.json", where, "result не соответствует ответу на mcq");
        const rub = q.type === "open" ? q.rubric.length : 0;
        for (const r of [...(a.selfRubric ?? []), ...(a.review?.rubricMet ?? [])]) {
          if (r >= rub) err("progress.json", where, `пункт rubric ${r} не существует`);
        }
      });
      p.reviewQueue.forEach((r, i) => {
        if (!findQ(r.question)) err("progress.json", `reviewQueue.${i}`, `вопрос ${r.question} не найден`);
      });
      p.questions.forEach((q, i) => {
        if (!steps.has(q.step)) err("progress.json", `questions.${i}`, `шаг ${q.step} не найден`);
      });
    }
  }

  return { errors, warnings, generated: steps.size, planned };
}

function checkStep(
  file: string,
  step: Step,
  outline: Map<string, Set<string>>,
  err: (f: string, w: string, m: string) => void,
  warn: (f: string, w: string, m: string) => void,
) {
  const slideIds = new Set<string>();
  step.slides.forEach((s, i) => {
    const w = `slides.${i}`;
    if (slideIds.has(s.id)) err(file, `${w}.id`, `повторяется id слайда «${s.id}»`);
    slideIds.add(s.id);

    if (s.kind === "pretest" && s.answer >= s.options.length)
      err(file, `${w}.answer`, "индекс ответа за пределами вариантов");
    if (s.kind === "code") {
      const n = s.code.split("\n").length;
      s.annotations.forEach((a, j) => {
        if (a.lines[1] > n)
          err(file, `${w}.annotations.${j}.lines`, `в коде ${n} строк, а аннотация ссылается на ${a.lines[1]}`);
      });
    }
    if (s.kind === "formula" && s.calc) {
      const declared = new Set(s.calc.variables.map((v) => v.name));
      s.calc.variables.forEach((v, j) => {
        if (v.min > v.max || v.value < v.min || v.value > v.max)
          err(file, `${w}.calc.variables.${j}`, "нужно min ≤ value ≤ max");
      });
      try {
        const c = compile(s.calc.expression);
        const undeclared = [...c.variables].filter((v) => !declared.has(v));
        for (const v of undeclared) err(file, `${w}.calc.expression`, `переменная «${v}» не объявлена`);
        if (undeclared.length) return;
        const result = c.evaluate(Object.fromEntries(s.calc.variables.map((v) => [v.name, v.value])));
        if (!Number.isFinite(result))
          err(file, `${w}.calc.expression`, "при начальных значениях результат не конечное число");
      } catch (e) {
        err(file, `${w}.calc.expression`, `не разбирается: ${(e as Error).message}`);
      }
      if (!s.calc.format.includes("{result}")) err(file, `${w}.calc.format`, "в format нет {result}");
    }
    if (s.kind === "diagram" && /\b(style|classDef|linkStyle)\b|%%\{init/.test(s.mermaid)) {
      warn(file, `${w}.mermaid`, "цвета и стили в Mermaid лучше не задавать: тему подставляет плеер");
    }
  });

  if (!step.slides.some((s) => s.kind !== "pretest")) err(file, "slides", "в шаге нет ни одного объясняющего слайда");

  const qIds = new Set<string>();
  step.quiz.forEach((q, i) => {
    const w = `quiz.${i}`;
    if (qIds.has(q.id)) err(file, `${w}.id`, `повторяется id вопроса «${q.id}»`);
    qIds.add(q.id);
    if (q.type === "mcq" && q.answer >= q.options.length)
      err(file, `${w}.answer`, "индекс ответа за пределами вариантов");
    if (q.origin) {
      if (!outline.get(q.origin.subtopic)?.has(q.origin.step))
        err(file, `${w}.origin`, `шага ${q.origin.subtopic}/${q.origin.step} нет в плане`);
      if (q.origin.subtopic === step.subtopic && q.origin.step === step.id)
        err(file, `${w}.origin`, "origin указывает на текущий шаг");
    }
  });
}

// ---------- CLI ----------
if (import.meta.url === `file://${process.argv[1]}`) {
  const dirs = process.argv.slice(2);
  if (dirs.length === 0) {
    console.error("Использование: npm run validate -- <папка курса> [<папка курса> …]");
    process.exit(2);
  }
  let failed = false;
  for (const dir of dirs) {
    const { errors, warnings, generated, planned } = validateCourseDir(dir);
    const rel = relative(process.cwd(), dir);
    const name = rel && !rel.startsWith("..") ? rel : dir;
    for (const e of errors) console.log(`✗ ${name}/${e.file}${e.where ? ` › ${e.where}` : ""}: ${e.msg}`);
    for (const w of warnings) console.log(`⚠ ${name}/${w.file}${w.where ? ` › ${w.where}` : ""}: ${w.msg}`);
    console.log(
      errors.length
        ? `${name}: ${errors.length} ошибок, ${warnings.length} предупреждений`
        : `✓ ${name}: ок — шагов сгенерировано ${generated} из ${planned}${warnings.length ? `, предупреждений ${warnings.length}` : ""}`,
    );
    failed ||= errors.length > 0;
  }
  process.exit(failed ? 1 : 0);
}
