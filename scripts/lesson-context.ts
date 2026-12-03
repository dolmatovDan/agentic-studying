/**
 * Сводка по курсу для генерации следующего шага (её читает скил /lesson).
 *
 *   npm run -s lesson:context -- <папка курса> [<подтема>/<NN>]
 *
 * Печатает markdown: план со статусами, какой шаг генерировать, о чём были
 * предыдущие шаги, что ученик повторяет и где ошибался, открытые вопросы ученика.
 * Если шаг не указан — берётся первый несгенерированный по плану.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Course, Progress, type Question, Step } from "../src/schema/index.ts";

type StepRef = { subtopic: string; step: string };
const key = (r: StepRef) => `${r.subtopic}/${r.step}`;

function readStep(dir: string, r: StepRef): Step | undefined {
  const f = join(dir, r.subtopic, `${r.step}.json`);
  if (!existsSync(f)) return undefined;
  const res = Step.safeParse(JSON.parse(readFileSync(f, "utf8")));
  return res.success ? res.data : undefined;
}

function oneLine(s: string, max = 160): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function describeAnswer(q: Question, answer: number | string): string {
  if (q.type === "mcq" && typeof answer === "number") return `«${q.options[answer] ?? `#${answer}`}»`;
  return `«${oneLine(String(answer), 200)}»`;
}

function correctAnswer(q: Question): string {
  return q.type === "mcq" ? `«${q.options[q.answer]}»` : oneLine(q.reference, 240);
}

export function lessonContext(dir: string, target?: string, today = new Date()): string {
  const course = Course.parse(JSON.parse(readFileSync(join(dir, "course.json"), "utf8")));
  const progressFile = join(dir, "progress.json");
  const progress = existsSync(progressFile)
    ? Progress.parse(JSON.parse(readFileSync(progressFile, "utf8")))
    : Progress.parse({ schemaVersion: 1, course: course.id });

  const plan = course.subtopics.flatMap((sub) =>
    sub.steps.map((st) => ({ sub, st, ref: { subtopic: sub.id, step: st.id } })),
  );
  const steps = new Map(plan.map((p) => [key(p.ref), readStep(dir, p.ref)]));
  const out: string[] = [];
  const line = (s = "") => out.push(s);

  line(`# Курс «${course.title}» (\`${course.id}\`, язык: ${course.lang})`);
  line();
  line(oneLine(course.description, 400));
  if (course.code) {
    let head = "?";
    try {
      head = execFileSync("git", ["-C", course.code.repo, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    } catch {
      head = "репозиторий недоступен";
    }
    const same = head.startsWith(course.code.commit) || course.code.commit.startsWith(head);
    line();
    line(
      `Код: \`${course.code.repo}\` @ \`${course.code.commit}\`${same ? " (совпадает с HEAD)" : ` — **HEAD сейчас \`${head}\`, код мог измениться**`}`,
    );
  }

  // ---------- цели ----------
  line();
  line("## Цели ученика (план и шаги должны вести к ним)");
  line();
  if (course.goals.length === 0) line("Не заданы.");
  for (const g of course.goals) line(`- ${g}`);

  // ---------- план ----------
  line();
  line("## План");
  for (const sub of course.subtopics) {
    line();
    line(`**${sub.title}** (\`${sub.id}\`) — ${oneLine(sub.summary)}`);
    for (const st of sub.steps) {
      const k = `${sub.id}/${st.id}`;
      const status = progress.steps[k]?.status ?? (steps.get(k) ? "сгенерирован, не начат" : "НЕ СГЕНЕРИРОВАН");
      line(
        `- \`${k}\` ${st.title} — ${status === "done" ? "пройден" : status === "in_progress" ? "в процессе" : status}`,
      );
    }
  }

  // ---------- что генерировать ----------
  const idx = target ? plan.findIndex((p) => key(p.ref) === target) : plan.findIndex((p) => !steps.get(key(p.ref)));
  line();
  line("## Что генерировать");
  line();
  if (idx < 0) {
    line(
      target
        ? `Шага \`${target}\` нет в плане.`
        : "Все шаги плана сгенерированы. Нужен новый план (новая подтема) — спроси ученика.",
    );
  } else {
    const t = plan[idx];
    if (t) {
      line(`Шаг \`${key(t.ref)}\` «${t.st.title}» → файл \`${t.ref.subtopic}/${t.ref.step}.json\``);
      line(`Из плана: ${t.st.summary}`);
      const sub = course.subtopics.find((s) => s.id === t.ref.subtopic);
      const mats = [...(sub?.sources ?? []), ...course.sources];
      if (mats.length) {
        line();
        line("Материалы ученика (главный источник шага — перечитай их):");
        for (const s of mats) {
          line(`- ${s.label}: ${s.kind === "web" ? s.url : s.kind === "vault" ? `VAULT/${s.path}` : s.path}`);
        }
      }
      if (steps.get(key(t.ref))) line("**Файл уже существует — генерация его перезапишет.**");
    }
  }

  // ---------- предыдущие шаги ----------
  const before = (idx < 0 ? plan : plan.slice(0, idx)).filter((p) => steps.get(key(p.ref)));
  if (before.length) {
    line();
    line("## Уже пройденный материал (не повторять, опираться)");
    for (const p of before.slice(-4)) {
      const s = steps.get(key(p.ref)) as Step;
      line();
      line(`### \`${key(p.ref)}\` ${s.title}`);
      line(`Цель: ${oneLine(s.goal)}`);
      line(`Слайды: ${s.slides.map((sl) => `«${sl.title}»`).join("; ")}`);
      line(`Вопросы: ${s.quiz.map((q) => `«${oneLine(q.prompt, 100)}»`).join("; ")}`);
    }
  }

  // ---------- повторение ----------
  const findQ = (qk: string) => {
    const [sub, st, id] = qk.split("/");
    return steps.get(`${sub}/${st}`)?.quiz.find((q) => q.id === id);
  };
  const lastAttempt = (qk: string) => [...progress.attempts].reverse().find((a) => a.question === qk);
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const order = { sure_wrong: 0, wrong: 1, partial: 2, question: 3, explanation: 3, scheduled: 4 } as const;
  const queue = [...progress.reviewQueue].sort(
    (a, b) => order[a.reason] - order[b.reason] || a.due.localeCompare(b.due),
  );

  line();
  line("## Повторение (кандидаты для вопросов с `origin`)");
  line();
  if (queue.length === 0) line("Очередь пуста.");
  for (const r of queue) {
    const q = findQ(r.question);
    const a = lastAttempt(r.question);
    if (!q) continue;
    const due = r.due <= todayStr ? "пора" : `с ${r.due}`;
    line(`- \`${r.question}\` [${r.reason}, ${due}] «${oneLine(q.prompt, 140)}»`);
    if (a)
      line(
        `  - ответ ученика: ${describeAnswer(q, a.answer)} (уверенность: ${a.confidence})${a.review ? `; разбор: ${oneLine(a.review.feedback, 200)}` : ""}`,
      );
    line(`  - верно: ${correctAnswer(q)}`);
  }

  // ---------- открытые ответы без проверки и вопросы ученика ----------
  const pending = progress.attempts.filter((a) => a.result === "pending").length;
  const open = progress.questions.filter((q) => !q.answer);
  if (pending || open.length) {
    line();
    line("## Ещё не разобрано (/review)");
    line();
    if (pending) line(`- открытых ответов ждут проверки: ${pending}`);
    for (const q of open) line(`- вопрос ученика по \`${q.step}\`: «${oneLine(q.text, 200)}»`);
    line("- если вопрос ученика относится к теме генерируемого шага — ответь на него в шаге.");
  }

  return out.join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [dir, target] = process.argv.slice(2);
  if (!dir) {
    console.error("Использование: npm run -s lesson:context -- <папка курса> [<подтема>/<NN>]");
    process.exit(2);
  }
  console.log(lessonContext(dir, target));
}
