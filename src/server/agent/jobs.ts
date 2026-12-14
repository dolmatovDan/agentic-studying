/**
 * Задачи агента: запуск, лог событий, подписка, отмена. Сам агент — за интерфейсом
 * `Runner` (реализации выбираются в providers.ts).
 *
 * Правило: по одному курсу одновременно идёт не больше одной задачи (агент пишет
 * в его файлы); новые курсы создаются тоже по одному.
 */

import { randomUUID } from "node:crypto";
import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import type { AgentEvent, AgentJob, AgentJobRequest, AgentUsageRecord } from "../../lib/api.ts";
import { Grade, LectureKey, Slug, StepKey } from "../../schema/index.ts";
import { AttachmentName, MAX_IMAGES } from "../attachments.ts";

const Text = (max: number) => z.string().trim().min(2).max(max);

const MaterialsBody = z
  .strictObject({
    urls: z.array(z.url()).max(20).optional(),
    files: z
      .array(
        z
          .string()
          .regex(/^(upload|vault):[^\0]+$/)
          .max(500),
      )
      .max(20)
      .optional(),
  })
  .optional();

export const AgentJobRequestBody = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("next-step"), course: Slug }),
  z.strictObject({
    kind: z.literal("new-course"),
    topic: Text(500),
    goals: z.array(Text(300)).max(10).optional(),
    materials: MaterialsBody,
  }),
  z.strictObject({ kind: z.literal("add-goal"), course: Slug, goal: Text(500), materials: MaterialsBody }),
  z.strictObject({
    kind: z.literal("insert-step"),
    course: Slug,
    after: StepKey,
    topic: Text(500),
    materials: MaterialsBody,
  }),
  z.strictObject({ kind: z.literal("review"), course: Slug }),
  z.strictObject({
    kind: z.literal("ask"),
    course: Slug,
    step: StepKey,
    slide: z.number().int().min(0).optional(),
    text: Text(2000),
    quote: Text(2000).optional(),
    quoteFrom: z.enum(["slide", "answer"]).optional(),
    quoteContext: z
      .strictObject({
        before: z.string().max(400).optional(),
        after: z.string().max(400).optional(),
        lines: z.tuple([z.number().int().min(1), z.number().int().min(1)]).optional(),
        block: z.number().int().min(1).optional(),
        blocks: z.number().int().min(1).optional(),
        question: z.number().int().min(0).optional(),
      })
      .optional(),
    images: z.array(AttachmentName).max(MAX_IMAGES).optional(),
  }),
  z.strictObject({ kind: z.literal("notes"), course: Slug, step: StepKey }),
  z.strictObject({ kind: z.literal("lecture-cards"), lecture: LectureKey }),
  z.strictObject({ kind: z.literal("check"), card: z.string().min(3).max(300), answer: Text(4000) }),
  z.strictObject({ kind: z.literal("grade"), course: Slug, step: StepKey }),
  z.strictObject({ kind: z.literal("mistake"), course: Slug, step: StepKey }),
  z.strictObject({
    kind: z.literal("ask-card"),
    card: z.string().min(3).max(300),
    text: Text(2000),
    answer: z.union([z.number().int().min(0), z.string().trim().min(1).max(4000)]),
    result: Grade.optional(),
    history: z
      .array(z.strictObject({ q: z.string().max(2000), a: z.string().max(8000) }))
      .max(6)
      .optional(),
  }),
  z.strictObject({ kind: z.literal("explain"), course: Slug, step: StepKey, text: Text(4000) }),
  z.strictObject({ kind: z.literal("card"), course: Slug, question: z.number().int().min(0) }),
]) satisfies z.ZodType<AgentJobRequest>;

export type RunSpec = {
  prompt: string;
  effort: "low" | "medium" | "high";
  /** skill — скилы /lesson и /review с правом записи; answer — только чтение, ответ текстом. */
  mode: "skill" | "answer";
  signal: AbortSignal;
  onEvent: (e: Omit<AgentEvent, "at">) => void;
  /** Лимит трат на эту задачу (иначе — общий AGENT_MAX_USD). */
  budgetUsd?: number;
};
export type RunResult = { result: string; costUsd?: number };
/** Запускает агента; бросает исключение при ошибке. */
export type Runner = (spec: RunSpec) => Promise<RunResult>;

export class JobConflict extends Error {}

/** Как превратить запрос из плеера в промпт для агента (скилы /lesson и /review). */
export function describe(req: AgentJobRequest): {
  title: string;
  prompt: string;
  effort: RunSpec["effort"];
  mode: RunSpec["mode"];
} {
  switch (req.kind) {
    case "ask":
      // Промпт с содержимым шага собирает app.ts (ask.ts) и передаёт в start().
      return { title: "Вопрос по слайду", prompt: req.text, effort: "medium", mode: "answer" };
    case "notes":
      // Промпт собирает app.ts (notes.ts), ответ агента сервер вставляет в konspekt.md.
      return { title: "Конспект шага", prompt: req.step, effort: "medium", mode: "answer" };
    case "lecture-cards":
      // Промпт и запись колоды — в app.ts (lectures.ts).
      return { title: `Вопросы по лекции ${req.lecture}`, prompt: req.lecture, effort: "medium", mode: "answer" };
    case "grade":
      // Промпт собирает app.ts (grade.ts), вердикты сервер применяет к progress.json.
      return { title: "Проверка ответов квиза", prompt: req.step, effort: "low", mode: "answer" };
    case "mistake":
      // Промпт собирает app.ts (mistake.ts), разборы сервер пишет в попытки progress.json.
      return { title: "Разбор ошибок «уверен, но ошибся»", prompt: req.step, effort: "low", mode: "answer" };
    case "card":
      // Промпт собирает app.ts (card.ts), карточку сервер пишет в cards.json и очередь.
      return { title: "Карточка из вопроса", prompt: String(req.question), effort: "low", mode: "answer" };
    case "explain":
      // Промпт собирает app.ts (explain.ts), отзыв и карточки сервер пишет в прогресс.
      return { title: "Объясни сам", prompt: req.text, effort: "low", mode: "answer" };
    case "check":
      return { title: "Проверка ответа", prompt: req.answer, effort: "low", mode: "answer" };
    case "ask-card":
      // Промпт с карточкой и источником собирает app.ts (ask-card.ts).
      return { title: "Вопрос по карточке", prompt: req.text, effort: "low", mode: "answer" };
    case "next-step":
      return { title: "Следующий шаг", prompt: `/lesson ${req.course}`, effort: "high", mode: "skill" };
    case "add-goal":
      return {
        title: "Новая цель",
        prompt: `/lesson ${req.course} хочу ещё разобраться в: ${req.goal}`,
        effort: "high",
        mode: "skill",
      };
    case "insert-step":
      return {
        title: "Дополнительный шаг",
        prompt: `/lesson ${req.course} добавь шаг сразу после ${req.after}: ${req.topic}`,
        effort: "high",
        mode: "skill",
      };
    case "new-course": {
      const goals = req.goals?.length
        ? `\n\nЧто хочу уметь в итоге:\n${req.goals.map((g) => `- ${g}`).join("\n")}`
        : "";
      return {
        title: `Новый курс: ${req.topic}`,
        prompt: `/lesson ${req.topic}${goals}`,
        effort: "high",
        mode: "skill",
      };
    }
    case "review":
      return { title: "Разбор ответов", prompt: `/review ${req.course}`, effort: "medium", mode: "skill" };
  }
}

type Listener = (msg: { type: "job"; job: AgentJob } | { type: "event"; event: AgentEvent }) => void;

export type JobManagerOptions = {
  provider?: string;
  runner: Runner;
  /** Список курсов — чтобы понять, какой курс создала задача new-course. */
  courseIds?: () => string[];
  now?: () => Date;
  /** Сколько завершённых задач держать в памяти. */
  keep?: number;
  /**
   * JSONL-файл, куда дописывается строка {at, kind, course, status, costUsd} по каждой
   * завершённой задаче (для статистики трат). Без него расход не сохраняется.
   */
  usageFile?: string;
};

export class JobManager {
  private jobs = new Map<string, AgentJob>();
  private aborts = new Map<string, AbortController>();
  private listeners = new Map<string, Set<Listener>>();
  private done = new Map<string, Promise<void>>();

  constructor(private opts: JobManagerOptions) {}

  private now() {
    return (this.opts.now?.() ?? new Date()).toISOString();
  }

  /**
   * Вопросы и конспект не мешают генерации и разбору (агент только читает, пишет сервер),
   * но идут по одному каждого вида. Вопрос по карточке ничего не пишет — без блокировки
   * (undefined): отменённый при переходе к следующей карточке не мешает спросить снова.
   */
  private lockKey(j: { kind: AgentJob["kind"]; course?: string }): string | undefined {
    if (j.kind === "ask-card" || j.kind === "card") return undefined;
    if (j.kind === "new-course") return "#new-course";
    if (["ask", "notes", "grade", "mistake", "explain"].includes(j.kind)) return `#${j.kind}:${j.course}`;
    if (j.kind === "lecture-cards" || j.kind === "check") return `#${j.kind}`;
    return j.course ?? "";
  }

  private running(key: string | undefined) {
    if (key === undefined) return undefined;
    return [...this.jobs.values()].find((j) => j.status === "running" && this.lockKey(j) === key);
  }

  /**
   * Запустить задачу. `opts.prompt` заменяет промпт из describe() (для ask его собирает app.ts),
   * `opts.after` выполняется после успешного ответа агента (для ask — запись ответа в прогресс);
   * его ошибка делает задачу ошибочной, а возвращённая строка заменяет итог задачи
   * (для ask — ответ без служебного блока карточки).
   */
  start(
    req: AgentJobRequest,
    opts: {
      prompt?: string;
      question?: number;
      after?: (r: RunResult) => Promise<unknown>;
      /** Лимит трат на задачу. */
      budgetUsd?: number;
      /** После завершения при любом исходе (уборка временных файлов). */
      onSettled?: () => Promise<void> | void;
    } = {},
  ): AgentJob {
    const busy = this.running(this.lockKey({ kind: req.kind, course: "course" in req ? req.course : undefined }));
    if (busy) throw new JobConflict(`уже идёт задача «${busy.title}»`);

    const d = describe(req);
    const { title, effort, mode } = d;
    const prompt = opts.prompt ?? d.prompt;
    const job: AgentJob = {
      id: randomUUID(),
      kind: req.kind,
      course: "course" in req ? req.course : undefined,
      title,
      status: "running",
      startedAt: this.now(),
      ...(opts.question === undefined ? {} : { question: opts.question }),
      events: [],
    };
    this.jobs.set(job.id, job);
    const abort = new AbortController();
    this.aborts.set(job.id, abort);
    const before = new Set(this.opts.courseIds?.() ?? []);

    const run = this.opts
      .runner({
        prompt,
        effort,
        mode,
        signal: abort.signal,
        budgetUsd: opts.budgetUsd,
        onEvent: (e) => {
          const event = { ...e, at: this.now() };
          job.events.push(event);
          this.emit(job.id, { type: "event", event });
        },
      })
      .then(async (r) => {
        if (abort.signal.aborted) return { ok: false as const, cancelled: true };
        const shown = await opts.after?.(r); // ошибка записи результата — ошибка задачи
        return { ok: true as const, r: typeof shown === "string" ? { ...r, result: shown } : r };
      })
      .then(
        (x) => {
          if (x.ok) {
            job.result = x.r.result;
            job.costUsd = x.r.costUsd;
            job.status = "done";
          } else job.status = "cancelled";
        },
        (e: unknown) => {
          job.status = abort.signal.aborted ? "cancelled" : "error";
          if (!abort.signal.aborted) job.error = e instanceof Error ? e.message : String(e);
        },
      )
      .finally(async () => {
        if (req.kind === "new-course" && this.opts.courseIds) {
          job.course = this.opts.courseIds().find((id) => !before.has(id));
        }
        job.finishedAt = this.now();
        Promise.resolve()
          .then(() => opts.onSettled?.())
          .catch((e) => console.warn("уборка после задачи:", e));
        this.aborts.delete(job.id);
        this.emit(job.id, { type: "job", job: this.snapshot(job) });
        this.listeners.delete(job.id);
        this.prune();
        await this.recordUsage(job);
      });
    this.done.set(job.id, run);
    return this.snapshot(job);
  }

  /** Какая задача мешает запустить эту (или undefined). */
  busy(req: AgentJobRequest): AgentJob | undefined {
    const j = this.running(this.lockKey({ kind: req.kind, course: "course" in req ? req.course : undefined }));
    return j && this.snapshot(j);
  }

  get(id: string): AgentJob | undefined {
    const j = this.jobs.get(id);
    return j && this.snapshot(j);
  }

  /** Последние задачи, новые первыми. */
  list(filter: { course?: string } = {}): AgentJob[] {
    return [...this.jobs.values()]
      .filter((j) => !filter.course || j.course === filter.course)
      .reverse()
      .map((j) => this.snapshot(j));
  }

  cancel(id: string): boolean {
    const a = this.aborts.get(id);
    if (!a) return false;
    a.abort();
    return true;
  }

  /** Подписка на задачу. Возвращает отписку. Для завершённой задачи слушатель не вызывается. */
  subscribe(id: string, l: Listener): () => void {
    const set = this.listeners.get(id) ?? new Set();
    set.add(l);
    this.listeners.set(id, set);
    return () => set.delete(l);
  }

  /** Для тестов: дождаться окончания задачи. */
  async settled(id: string) {
    await this.done.get(id);
  }

  /** Дописать строку о завершённой задаче в usageFile. Ошибка записи задачу не ломает. */
  private async recordUsage(job: AgentJob) {
    const file = this.opts.usageFile;
    if (!file) return;
    const line: AgentUsageRecord = {
      provider: this.opts.provider,
      at: job.finishedAt ?? this.now(),
      kind: job.kind,
      ...(job.course ? { course: job.course } : {}),
      status: job.status,
      ...(job.costUsd === undefined ? {} : { costUsd: job.costUsd }),
    };
    try {
      await mkdir(dirname(file), { recursive: true });
      await appendFile(file, `${JSON.stringify(line)}\n`);
    } catch (e) {
      console.warn(`⚠ не удалось записать расход агента в ${file}: ${(e as Error).message}`);
    }
  }

  private emit(id: string, msg: Parameters<Listener>[0]) {
    for (const l of this.listeners.get(id) ?? []) l(msg);
  }

  private snapshot(j: AgentJob): AgentJob {
    return { ...j, events: [...j.events] };
  }

  private prune() {
    const keep = this.opts.keep ?? 30;
    const finished = [...this.jobs.values()].filter((j) => j.status !== "running");
    for (const j of finished.slice(0, Math.max(0, finished.length - keep))) {
      this.jobs.delete(j.id);
      this.done.delete(j.id);
    }
  }
}
