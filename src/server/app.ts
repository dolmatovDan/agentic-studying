import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { type Context, Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import type {
  AgentJob,
  AgentStatusResponse,
  ApiError,
  ApiIssue,
  CourseDetailResponse,
  CourseListResponse,
  CourseSummary,
  DeleteCourseResponse,
  LecturesResponse,
  RenameCourseResponse,
  ReviewAnswerResponse,
  ReviewCard,
  ReviewSessionResponse,
  StatsResponse,
  StepResponse,
  UploadAttachmentResponse,
  UploadMaterialsResponse,
} from "../lib/api.ts";
import {
  CardId,
  Confidence,
  Course,
  type CourseCards,
  Grade,
  LectureDeck,
  Progress,
  Slug,
  Step,
  StepId,
} from "../schema/index.ts";
import { buildAskPrompt } from "./agent/ask.ts";
import { buildAskCardPrompt, type CardSource } from "./agent/ask-card.ts";
import { buildCardPrompt } from "./agent/card.ts";
import { buildCheckPrompt } from "./agent/check.ts";
import { buildExplainPrompt, parseExplain } from "./agent/explain.ts";
import { buildGradePrompt, type GradeItem, parseGrade } from "./agent/grade.ts";
import { AgentJobRequestBody, describe, JobConflict, type JobManager } from "./agent/jobs.ts";
import { buildMistakePrompt, mistakeItems, parseMistake } from "./agent/mistake.ts";
import { buildNotesPrompt, KONSPEKT_FILE, konspektSteps, upsertKonspekt } from "./agent/notes.ts";
import { AttachmentError, AttachmentName, attachmentsDir, CONTENT_TYPE, saveAttachment } from "./attachments.ts";
import { addCards, extractCards, removeCard } from "./cards.ts";
import { emptyProgress, generatedSteps, listCourseIds, readJson, summarize } from "./courses.ts";
import {
  buildLectureCardsPrompt,
  deckFile,
  type LectureInfo,
  listLectures,
  parseLectureCards,
  readDecks,
} from "./lectures.ts";
import { finishPdfs, MaterialError, materialsPrompt, resolveMaterials, saveMaterials } from "./materials.ts";
import { checkPdfTools } from "./pdf.ts";
import {
  applyLearnerQuestion,
  applyQuizSubmission,
  applySelfRubric,
  applyStepPatch,
  attemptStepKey,
  LearnerQuestionBody,
  localDate,
  ProgressError,
  QuizSubmissionBody,
  SelfRubricPatchBody,
  StepProgressPatchBody,
} from "./progress.ts";
import {
  InvalidProgressError,
  readCards,
  readLectureProgress,
  updateLectureProgress,
  updateProgress,
  updateProgressAndCards,
  writeAtomic,
} from "./progress-store.ts";
import {
  applyCourseReview,
  applyLectureReview,
  compareDue,
  courseDue,
  type DueEntry,
  daysUntil,
  gradeAnswer,
  lectureDue,
  SESSION_LIMIT,
} from "./repetition.ts";
import { applyReview } from "./review.ts";
import { loadStats } from "./stats.ts";

export type AppOptions = {
  /** Абсолютный путь к папке с курсами. */
  learningDir: string;
  /** Папка собранного фронтенда. Если задана — сервер отдаёт его (режим `npm start`). */
  staticDir?: string;
  /** Выбранный агент. Без него ручки /api/agent отвечают «не настроен». */
  agent?: { jobs?: JobManager; status: AgentStatusResponse; maxBudgetUsd?: number };
  /** Временная папка для загруженных PDF (до перевода в markdown). */
  uploadsDir?: string;
  /** JSONL с расходом агента (его пишет JobManager) — для статистики. */
  usageFile?: string;
  /** Конспекты лекций (только чтение). По умолчанию — `<LEARNING_DIR>/../lectures`. */
  lecturesDir?: string;
};

const CourseParams = z.object({ id: Slug });
const ReviewAnswerBody = z.strictObject({
  card: z.string().min(3).max(300),
  answer: z.union([z.number().int().min(0), z.string().trim().min(1).max(4000)]),
  grade: Grade.optional(),
  /** Уверенность до ответа; старые клиенты её не шлют. */
  confidence: Confidence.optional(),
});
const StepParams = z.object({ id: Slug, subtopic: Slug, step: StepId });
const AttemptParams = z.object({ id: Slug, index: z.coerce.number().int().min(0) });

const fail = (c: Context, status: 400 | 404 | 409 | 422 | 503, body: ApiError) => c.json(body, status);

/** Параметры пути проверяются схемой до обращения к файловой системе — это и есть защита от path traversal. */
function parseParams<T extends z.ZodType>(c: Context, schema: T): z.infer<T> | Response {
  const res = schema.safeParse(c.req.param());
  if (res.success) return res.data;
  const issues: ApiIssue[] = res.error.issues.map((i) => ({ path: i.path, message: i.message }));
  return fail(c, 400, { error: "некорректные параметры", issues });
}

/** Тело запроса: JSON, проверенный схемой. Иначе 400. */
async function parseBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T> | Response> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    return fail(c, 400, { error: "тело запроса — не JSON" });
  }
  const res = schema.safeParse(raw);
  if (res.success) return res.data;
  const issues: ApiIssue[] = res.error.issues.map((i) => ({ path: i.path, message: i.message }));
  return fail(c, 400, { error: "некорректное тело запроса", issues });
}

/** Ошибки чтения файлов урока — как HTTP-ответы. */
class HttpFail extends Error {
  constructor(
    readonly status: 400 | 404 | 422,
    readonly body: ApiError,
  ) {
    super(body.error);
  }
}

export function createApp({
  learningDir,
  staticDir,
  agent,
  usageFile,
  lecturesDir: lecturesOpt,
  uploadsDir = join(tmpdir(), "agentic-studying-uploads"),
}: AppOptions) {
  const lecturesDir = lecturesOpt ?? join(learningDir, "..", "lectures");
  const app = new Hono();
  const api = new Hono();

  api.get("/courses", async (c) => {
    const courses: CourseSummary[] = [];
    const invalid: CourseListResponse["invalid"] = [];
    for (const id of listCourseIds(learningDir)) {
      const dir = join(learningDir, id);
      const res = await readJson(join(dir, "course.json"), Course, "course.json");
      if (res.ok) courses.push(summarize(dir, res.data));
      else if (res.reason === "invalid") invalid.push({ id, issues: res.issues });
    }
    return c.json<CourseListResponse>({ courses, invalid });
  });

  api.get("/courses/:id", async (c) => {
    const p = parseParams(c, CourseParams);
    if (p instanceof Response) return p;
    const dir = join(learningDir, p.id);

    const course = await readJson(join(dir, "course.json"), Course, "course.json");
    if (!course.ok) {
      return course.reason === "missing"
        ? fail(c, 404, { error: `курс «${p.id}» не найден` })
        : fail(c, 422, { error: "course.json не прошёл схему", issues: course.issues });
    }
    const progress = await readJson(join(dir, "progress.json"), Progress, "progress.json");
    if (!progress.ok && progress.reason === "invalid") {
      return fail(c, 422, { error: "progress.json не прошёл схему", issues: progress.issues });
    }
    return c.json<CourseDetailResponse>({
      course: course.data,
      progress: progress.ok ? progress.data : emptyProgress(p.id),
      generated: generatedSteps(dir, course.data),
      konspekt: existsSync(join(dir, KONSPEKT_FILE))
        ? konspektSteps(readFileSync(join(dir, KONSPEKT_FILE), "utf8"))
        : [],
    });
  });

  // Удаление — перенос папки курса в LEARNING_DIR/.trash/ (скрытые папки не считаются курсами).
  api.delete("/courses/:id", async (c) => {
    const p = parseParams(c, CourseParams);
    if (p instanceof Response) return p;
    const dir = join(learningDir, p.id);
    if (!existsSync(join(dir, "course.json"))) return fail(c, 404, { error: `курс «${p.id}» не найден` });
    const busy = agent?.jobs?.list({ course: p.id }).find((j) => j.status === "running");
    if (busy) return fail(c, 409, { error: `по курсу идёт задача «${busy.title}» — дождись её или останови` });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const trash = join(".trash", `${p.id}-${stamp}`);
    await mkdir(join(learningDir, ".trash"), { recursive: true });
    await rename(dir, join(learningDir, trash));
    return c.json<DeleteCourseResponse>({ id: p.id, trash });
  });

  api.patch("/courses/:id", async (c) => {
    const p = parseParams(c, CourseParams);
    if (p instanceof Response) return p;
    const body = await parseBody(c, z.strictObject({ title: z.string().trim().min(1).max(120) }));
    if (body instanceof Response) return body;
    const file = join(learningDir, p.id, "course.json");
    const res = await readJson(file, Course, "course.json");
    if (!res.ok) {
      return res.reason === "missing"
        ? fail(c, 404, { error: `курс «${p.id}» не найден` })
        : fail(c, 422, { error: "course.json не прошёл схему", issues: res.issues });
    }
    // Агент может переписать course.json (план курса) — не гоняемся с ним.
    const busy = agent?.jobs?.list({ course: p.id }).find((j) => j.status === "running");
    if (busy) return fail(c, 409, { error: `по курсу идёт задача «${busy.title}» — дождись её` });
    // Меняем только title в исходном JSON — без полей по умолчанию, которые добавил бы парсер схемы.
    const raw = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
    await writeAtomic(file, `${JSON.stringify({ ...raw, title: body.title }, null, 2)}\n`);
    return c.json<RenameCourseResponse>({ ...res.data, title: body.title });
  });

  api.get("/courses/:id/steps/:subtopic/:step", async (c) => {
    const p = parseParams(c, StepParams);
    if (p instanceof Response) return p;
    const label = `${p.subtopic}/${p.step}.json`;
    const res = await readJson(join(learningDir, p.id, p.subtopic, `${p.step}.json`), Step, label);
    if (res.ok) return c.json<StepResponse>(res.data);
    return res.reason === "missing"
      ? fail(c, 404, { error: `шаг ${p.id}/${p.subtopic}/${p.step} не найден` })
      : fail(c, 422, { error: `${label} не прошёл схему`, issues: res.issues });
  });

  api.get("/stats", async (c) => c.json<StatsResponse>(await loadStats(learningDir, usageFile, new Date())));

  /* ---------------- Материалы к теме ---------------- */

  api.post("/materials", async (c) => {
    let form: Record<string, string | File | (string | File)[]>;
    try {
      form = await c.req.parseBody({ all: true });
    } catch {
      return fail(c, 400, { error: "ожидается multipart/form-data с полем files" });
    }
    const raw = form.files;
    const files = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter((f): f is File => typeof f !== "string");
    try {
      if (files.some((file) => file.name.toLowerCase().endsWith(".pdf"))) {
        try {
          await checkPdfTools();
        } catch {
          throw new MaterialError("Для обработки PDF выполни npm run setup и повтори загрузку.");
        }
      }
      const saved = await saveMaterials(files, { learningDir, uploadsDir });
      return c.json<UploadMaterialsResponse>({ files: saved });
    } catch (e) {
      if (e instanceof MaterialError) return fail(c, 422, { error: e.message });
      throw e;
    }
  });

  /* ---------------- Повторение: курсы + лекции ---------------- */

  function findLecture(key: string): LectureInfo {
    const [course] = key.split("/");
    const l = listLectures(lecturesDir)
      .find((c) => c.id === course)
      ?.lectures.find((x) => `${x.course}/${x.stem}` === key);
    if (!l) throw new HttpFail(404, { error: `конспект ${key} не найден в lectures/` });
    return l;
  }

  type LoadedCard = Pick<ReviewCard, "id" | "source" | "question">;

  /** Карточка по id: вопрос из шага курса или из колоды лекции. */
  async function loadCard(id: string, cache = new Map<string, unknown>()): Promise<LoadedCard> {
    const once = async <T>(k: string, f: () => Promise<T>): Promise<T> => {
      if (!cache.has(k)) cache.set(k, await f());
      return cache.get(k) as T;
    };
    const m = id.match(/^c:([a-z0-9-]+):([a-z0-9-]+)\/(\d{2})\/([a-z0-9-]+)$/);
    if (m) {
      const [, courseId = "", sub = "", stepId = "", qid = ""] = m;
      const course = await once(`course:${courseId}`, () => loadCourse(courseId));
      const href = `#/courses/${courseId}/steps/${sub}/${stepId}`;
      if (CardId.safeParse(qid).success) {
        // Своя карточка курса (cards.json): шаг мог быть перегенерирован — название берём из плана.
        const store = await once(`cards:${courseId}`, () => readCards(courseDir(courseId), courseId));
        const card = store.cards.find((x) => x.id === qid && x.step === `${sub}/${stepId}`);
        if (!card) throw new HttpFail(404, { error: `карточки ${id} нет` });
        const stepTitle =
          course.subtopics.find((x) => x.id === sub)?.steps.find((x) => x.id === stepId)?.title ?? `${sub}/${stepId}`;
        return {
          id,
          question: card.question,
          source: { kind: "course", course: courseId, courseTitle: course.title, stepTitle, href },
        };
      }
      const step = await once(`step:${courseId}/${sub}/${stepId}`, () => loadStep(courseId, sub, stepId));
      const question = step.quiz.find((q) => q.id === qid);
      if (!question) throw new HttpFail(404, { error: `вопроса ${id} нет в шаге` });
      return {
        id,
        question,
        source: {
          kind: "course",
          course: courseId,
          courseTitle: course.title,
          stepTitle: step.title,
          href,
        },
      };
    }
    const l = id.match(/^l:([a-z0-9-]+)\/(\d{2}(?:\.\d+)?-[a-z0-9-]+)\/([a-z0-9-]+)$/);
    if (l) {
      const [, course = "", stem = "", qid = ""] = l;
      const deck = await once(`deck:${course}/${stem}`, async () => {
        const res = await readJson(deckFile(learningDir, course, stem), LectureDeck, `${course}/${stem}`);
        if (!res.ok) throw new HttpFail(404, { error: `колоды ${course}/${stem} нет` });
        return res.data;
      });
      const question = deck.questions.find((q) => q.id === qid);
      if (!question) throw new HttpFail(404, { error: `вопроса ${id} нет в колоде` });
      return {
        id,
        question,
        source: {
          kind: "lecture",
          course,
          key: `${course}/${stem}`,
          lectureTitle: deck.title,
          path: join(lecturesDir, course, `${stem}.md`),
          section: deck.sections[qid],
        },
      };
    }
    throw new HttpFail(400, { error: `непонятный id карточки: ${id}` });
  }

  api.get("/review", async (c) => {
    const now = new Date();
    const today = localDate(now);
    const entries: DueEntry[] = [];
    for (const id of listCourseIds(learningDir)) {
      const res = await readJson(join(courseDir(id), "progress.json"), Progress, "progress.json");
      if (res.ok) entries.push(...courseDue(id, res.data, today));
    }
    const lectureEntries = lectureDue(await readLectureProgress(learningDir), await readDecks(learningDir), now);
    entries.push(...lectureEntries);
    entries.sort(compareDue);
    const cache = new Map<string, unknown>();
    const cards: ReviewCard[] = [];
    for (const e of entries) {
      if (cards.length >= SESSION_LIMIT) break;
      const id = e.kind === "course" ? `c:${e.course}:${e.key}` : `l:${e.key}`;
      try {
        const card = await loadCard(id, cache);
        cards.push({ ...card, reason: e.reason, due: e.due, isNew: e.isNew });
      } catch {
        // вопрос удалён из шага или колоды — пропускаем
      }
    }
    return c.json<ReviewSessionResponse>({
      cards,
      total: entries.length,
      courses: entries.length - lectureEntries.length,
      lectures: lectureEntries.length,
    });
  });

  api.post("/review/answer", async (c) => {
    const body = await parseBody(c, ReviewAnswerBody);
    if (body instanceof Response) return body;
    try {
      const card = await loadCard(body.card);
      let result: Grade;
      try {
        result = gradeAnswer(card.question, body.answer, body.grade);
      } catch (e) {
        return fail(c, 422, { error: (e as Error).message });
      }
      const now = new Date();
      const answer = typeof body.answer === "string" ? body.answer.trim() : body.answer;
      let due: string;
      if (card.source.kind === "course") {
        const key = body.card.split(":")[2] as string;
        const p = await updateProgress(courseDir(card.source.course), card.source.course, (pr) =>
          applyCourseReview(pr, key, answer, result, now, body.confidence),
        );
        due = p.reviewQueue.find((r) => r.question === key)?.due ?? localDate(now, 1);
      } else {
        const key = body.card.slice(2);
        const p = await updateLectureProgress(learningDir, (pr) =>
          applyLectureReview(pr, key, answer, result, now, body.confidence),
        );
        due = p.reviewQueue.find((r) => r.question === key)?.due ?? localDate(now, 1);
      }
      return c.json<ReviewAnswerResponse>({ result, due, days: daysUntil(due, now) });
    } catch (e) {
      if (e instanceof HttpFail) return fail(c, e.status, e.body);
      if (e instanceof InvalidProgressError) return fail(c, 422, { error: e.message, issues: e.issues });
      throw e;
    }
  });

  api.get("/lectures/note", async (c) => {
    try {
      const lecture = findLecture(c.req.query("key") ?? "");
      const md = await readFile(lecture.path, "utf8");
      return c.json({ markdown: md.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "").trim() });
    } catch (e) {
      if (e instanceof HttpFail) return fail(c, e.status, e.body);
      throw e;
    }
  });

  api.get("/lectures", async (c) => {
    const decks = new Map((await readDecks(learningDir)).map((d) => [`${d.course}/${d.stem}`, d]));
    return c.json<LecturesResponse>({
      courses: listLectures(lecturesDir).map((lc) => ({
        id: lc.id,
        title: lc.title,
        lectures: lc.lectures.map((l) => {
          const key = `${l.course}/${l.stem}`;
          const d = decks.get(key);
          return {
            key,
            number: l.number,
            title: l.title,
            date: l.date,
            status: l.status,
            path: l.path,
            deck: d && {
              questions: d.questions.length,
              generatedAt: d.generatedAt,
              stale: l.modifiedAt > d.generatedAt,
            },
          };
        }),
      })),
    });
  });

  /* ---------------- Запись прогресса ---------------- */

  const courseDir = (id: string) => join(learningDir, id);

  async function loadCourse(id: string) {
    const res = await readJson(join(courseDir(id), "course.json"), Course, "course.json");
    if (res.ok) return res.data;
    if (res.reason === "missing") throw new HttpFail(404, { error: `курс «${id}» не найден` });
    throw new HttpFail(422, { error: "course.json не прошёл схему", issues: res.issues });
  }

  async function loadStep(id: string, subtopic: string, step: string) {
    const label = `${subtopic}/${step}.json`;
    const res = await readJson(join(courseDir(id), subtopic, `${step}.json`), Step, label);
    if (res.ok) return res.data;
    if (res.reason === "missing") throw new HttpFail(404, { error: `шаг ${id}/${subtopic}/${step} не найден` });
    throw new HttpFail(422, { error: `${label} не прошёл схему`, issues: res.issues });
  }

  /** Общая обёртка: курс существует, изменение по очереди, ошибки → 404/422. */
  async function write(c: Context, id: string, change: Parameters<typeof updateProgress>[2]) {
    try {
      await loadCourse(id);
      return c.json<Progress>(await updateProgress(courseDir(id), id, change));
    } catch (e) {
      if (e instanceof HttpFail) return fail(c, e.status, e.body);
      if (e instanceof ProgressError) return fail(c, e.status, { error: e.message });
      if (e instanceof InvalidProgressError) return fail(c, 422, { error: e.message, issues: e.issues });
      throw e;
    }
  }

  api.patch("/courses/:id/progress/steps/:subtopic/:step", async (c) => {
    const p = parseParams(c, StepParams);
    if (p instanceof Response) return p;
    const body = await parseBody(c, StepProgressPatchBody);
    if (body instanceof Response) return body;
    return write(c, p.id, async (progress) =>
      applyStepPatch(progress, await loadStep(p.id, p.subtopic, p.step), body, new Date()),
    );
  });

  api.post("/courses/:id/progress/steps/:subtopic/:step/quiz", async (c) => {
    const p = parseParams(c, StepParams);
    if (p instanceof Response) return p;
    const body = await parseBody(c, QuizSubmissionBody);
    if (body instanceof Response) return body;
    return write(c, p.id, async (progress) =>
      applyQuizSubmission(progress, await loadStep(p.id, p.subtopic, p.step), body, new Date()),
    );
  });

  api.patch("/courses/:id/progress/attempts/:index", async (c) => {
    const p = parseParams(c, AttemptParams);
    if (p instanceof Response) return p;
    const body = await parseBody(c, SelfRubricPatchBody);
    if (body instanceof Response) return body;
    return write(c, p.id, async (progress) => {
      const { subtopic, step } = attemptStepKey(progress, p.index);
      return applySelfRubric(progress, p.index, await loadStep(p.id, subtopic, step), body);
    });
  });

  /* ---------------- Картинки к вопросам ---------------- */

  api.post("/courses/:id/attachments", async (c) => {
    const p = parseParams(c, CourseParams);
    if (p instanceof Response) return p;
    if (!existsSync(join(courseDir(p.id), "course.json"))) return fail(c, 404, { error: `курс «${p.id}» не найден` });
    let file: unknown;
    try {
      file = (await c.req.parseBody()).file;
    } catch {
      return fail(c, 400, { error: "ожидается multipart/form-data с полем file" });
    }
    if (!(file instanceof File)) return fail(c, 400, { error: "нет файла" });
    try {
      return c.json<UploadAttachmentResponse>({ name: await saveAttachment(file, learningDir, p.id) });
    } catch (e) {
      if (e instanceof AttachmentError) return fail(c, 422, { error: e.message });
      throw e;
    }
  });

  api.get("/courses/:id/attachments/:name", async (c) => {
    const p = parseParams(c, z.object({ id: Slug, name: AttachmentName }));
    if (p instanceof Response) return p;
    const file = join(attachmentsDir(learningDir, p.id), p.name);
    if (!existsSync(file)) return fail(c, 404, { error: "картинка не найдена" });
    const ext = p.name.split(".").pop() ?? "";
    return c.body(readFileSync(file), 200, {
      "content-type": CONTENT_TYPE[ext] ?? "application/octet-stream",
      "cache-control": "private, max-age=31536000, immutable",
    });
  });

  api.post("/courses/:id/progress/questions", async (c) => {
    const p = parseParams(c, CourseParams);
    if (p instanceof Response) return p;
    const body = await parseBody(c, LearnerQuestionBody);
    if (body instanceof Response) return body;
    const [subtopic = "", step = ""] = body.step.split("/");
    return write(c, p.id, async (progress) => {
      await loadStep(p.id, subtopic, step);
      return applyLearnerQuestion(progress, body, new Date());
    });
  });

  /* ---------------- Свои карточки повторения (cards.json) ---------------- */

  api.get("/courses/:id/cards", async (c) => {
    const p = parseParams(c, CourseParams);
    if (p instanceof Response) return p;
    try {
      await loadCourse(p.id);
      return c.json<CourseCards>(await readCards(courseDir(p.id), p.id));
    } catch (e) {
      if (e instanceof HttpFail) return fail(c, e.status, e.body);
      if (e instanceof InvalidProgressError) return fail(c, 422, { error: e.message, issues: e.issues });
      throw e;
    }
  });

  // Убрать карточку: из cards.json, из очереди повторения и ссылки из вопросов и объяснений.
  api.delete("/courses/:id/cards/:card", async (c) => {
    const p = parseParams(c, z.object({ id: Slug, card: CardId }));
    if (p instanceof Response) return p;
    try {
      await loadCourse(p.id);
      const res = await updateProgressAndCards(courseDir(p.id), p.id, (pr, cards) => removeCard(pr, cards, p.card));
      return c.json<Progress>(res.progress);
    } catch (e) {
      if (e instanceof HttpFail) return fail(c, e.status, e.body);
      if (e instanceof ProgressError) return fail(c, e.status, { error: e.message });
      if (e instanceof InvalidProgressError) return fail(c, 422, { error: e.message, issues: e.issues });
      throw e;
    }
  });

  /* ---------------- Агент ---------------- */

  const agentStatus: AgentStatusResponse = agent?.status ?? {
    configured: false,
    model: "",
    reason: "агент не подключён",
  };
  api.get("/agent/status", (c) => c.json<AgentStatusResponse>(agentStatus));

  api.get("/agent/jobs", (c) => {
    const course = c.req.query("course");
    return c.json<AgentJob[]>(agent?.jobs?.list({ course }) ?? []);
  });

  api.post("/agent/jobs", async (c) => {
    const jobs = agent?.jobs;
    if (!jobs) return fail(c, 503, { error: agentStatus.reason ?? "агент не настроен" });
    const body = await parseBody(c, AgentJobRequestBody);
    if (body instanceof Response) return body;
    if ("course" in body && !existsSync(join(courseDir(body.course), "course.json"))) {
      return fail(c, 404, { error: `курс «${body.course}» не найден` });
    }
    try {
      if (body.kind === "insert-step") {
        const course = await loadCourse(body.course);
        const planned = course.subtopics.some((s) => s.steps.some((st) => `${s.id}/${st.id}` === body.after));
        if (!planned) return fail(c, 422, { error: `шага ${body.after} нет в плане курса` });
      }
      if ((body.kind === "new-course" || body.kind === "add-goal" || body.kind === "insert-step") && body.materials) {
        const busy = jobs.busy(body);
        if (busy) throw new JobConflict(`уже идёт задача «${busy.title}»`);
        const m = resolveMaterials(body.materials, { learningDir, uploadsDir });
        const prompt = describe(body).prompt + materialsPrompt(m, join(learningDir, ".."));
        // Перевод PDF скилом /pdf2md — отдельная работа: на каждый PDF лимит больше.
        const budgetUsd =
          m.pdfs.length && agent?.maxBudgetUsd !== undefined ? agent.maxBudgetUsd + 2 * m.pdfs.length : undefined;
        return c.json<AgentJob>(jobs.start(body, { prompt, budgetUsd, after: () => finishPdfs(m.pdfs) }), 202);
      }
      if (body.kind === "lecture-cards") {
        const busy = jobs.busy(body);
        if (busy) throw new JobConflict(`уже идёт задача «${busy.title}»`);
        const lecture = findLecture(body.lecture);
        const file = deckFile(learningDir, lecture.course, lecture.stem);
        const old = await readJson(file, LectureDeck, body.lecture);
        const prompt = buildLectureCardsPrompt(lecture, old.ok ? old.data : undefined);
        const after = async ({ result }: { result: string }) => {
          const deck = parseLectureCards(result, lecture, new Date());
          await mkdir(dirname(file), { recursive: true });
          await writeAtomic(file, `${JSON.stringify(deck, null, 2)}\n`);
        };
        return c.json<AgentJob>(jobs.start(body, { prompt, after }), 202);
      }
      if (body.kind === "grade") {
        const busy = jobs.busy(body);
        if (busy) throw new JobConflict(`уже идёт задача «${busy.title}»`);
        const [subtopic = "", stepId = ""] = body.step.split("/");
        const step = await loadStep(body.course, subtopic, stepId);
        const dir = courseDir(body.course);
        const read = await readJson(join(dir, "progress.json"), Progress, "progress.json");
        if (!read.ok) return fail(c, 422, { error: "нет прогресса по курсу" });
        const progress = read.data;
        const items: GradeItem[] = [];
        progress.attempts.forEach((a, i) => {
          const [sub, st, qid] = a.question.split("/");
          if (a.result !== "pending" || `${sub}/${st}` !== body.step || typeof a.answer !== "string") return;
          const q = step.quiz.find((x) => x.id === qid);
          if (q?.type === "open") items.push({ attempt: i, question: q, answer: a.answer });
        });
        if (!items.length) return fail(c, 422, { error: "нет непроверенных открытых ответов" });
        const after = async ({ result }: { result: string }) => {
          const grades = parseGrade(result, items);
          await updateProgress(dir, body.course, (p) => {
            // Ответы могли проверить параллельно через /review — берём только ещё ожидающие.
            const still = grades.filter((g) => p.attempts[g.attempt]?.result === "pending");
            return applyReview(
              p,
              (k) => (k === body.step ? step : undefined),
              { grades: still, answers: [] },
              new Date(),
            );
          });
        };
        return c.json<AgentJob>(jobs.start(body, { prompt: buildGradePrompt(step, items), after }), 202);
      }
      if (body.kind === "mistake") {
        const busy = jobs.busy(body);
        if (busy) throw new JobConflict(`уже идёт задача «${busy.title}»`);
        const [subtopic = "", stepId = ""] = body.step.split("/");
        const step = await loadStep(body.course, subtopic, stepId);
        const dir = courseDir(body.course);
        const read = await readJson(join(dir, "progress.json"), Progress, "progress.json");
        if (!read.ok) return fail(c, 422, { error: "нет прогресса по курсу" });
        const items = mistakeItems(read.data, step);
        if (!items.length) return fail(c, 422, { error: "нет ошибок «уверен, но ошибся» без разбора" });
        const after = async ({ result }: { result: string }) => {
          const notes = parseMistake(result, items);
          const at = new Date().toISOString();
          await updateProgress(dir, body.course, (p) => {
            const attempts = [...p.attempts];
            for (const n of notes) {
              const a = attempts[n.attempt];
              // Пишем только в ту же попытку и только если разбора ещё нет.
              if (!a || a.question !== read.data.attempts[n.attempt]?.question || a.result !== "wrong" || a.mistake) {
                continue;
              }
              attempts[n.attempt] = { ...a, mistake: { text: n.text, at } };
            }
            return { ...p, attempts };
          });
        };
        return c.json<AgentJob>(jobs.start(body, { prompt: buildMistakePrompt(step, items), after }), 202);
      }
      if (body.kind === "check") {
        const card = await loadCard(body.card);
        if (card.question.type !== "open") return fail(c, 422, { error: "агент проверяет только открытые вопросы" });
        const context =
          card.source.kind === "course"
            ? `курс «${card.source.courseTitle}», шаг «${card.source.stepTitle}»`
            : `конспект лекции «${card.source.lectureTitle}» (${card.source.path})`;
        return c.json<AgentJob>(
          jobs.start(body, { prompt: buildCheckPrompt(card.question, body.answer, context) }),
          202,
        );
      }
      if (body.kind === "ask-card") {
        // Вопрос по карточке повторения: ответ агента живёт в задаче, в прогресс не пишется.
        const card = await loadCard(body.card);
        const q = card.question;
        const fits =
          q.type === "mcq"
            ? typeof body.answer === "number" && body.answer < q.options.length
            : typeof body.answer === "string";
        if (!fits) return fail(c, 422, { error: "ответ не подходит к вопросу карточки" });
        let source: CardSource;
        if (card.source.kind === "course") {
          const [subtopic = "", stepId = ""] = (body.card.split(":")[2] ?? "").split("/");
          source = {
            kind: "course",
            course: await loadCourse(card.source.course),
            step: await loadStep(card.source.course, subtopic, stepId),
            stepFile: join(courseDir(card.source.course), subtopic, `${stepId}.json`),
            vaultDir: join(learningDir, ".."),
          };
        } else {
          const { lectureTitle, path, section } = card.source;
          source = { kind: "lecture", lectureTitle, path, section };
        }
        const prompt = buildAskCardPrompt({
          question: q,
          answer: body.answer,
          result: q.type === "mcq" ? undefined : body.result,
          source,
          history: body.history ?? [],
          text: body.text,
        });
        return c.json<AgentJob>(jobs.start(body, { prompt }), 202);
      }
      if (body.kind === "explain") {
        const busy = jobs.busy(body);
        if (busy) throw new JobConflict(`уже идёт задача «${busy.title}»`);
        const [subtopic = "", stepId = ""] = body.step.split("/");
        const course = await loadCourse(body.course);
        const step = await loadStep(body.course, subtopic, stepId);
        const dir = courseDir(body.course);
        // Объяснение сохраняем сразу (без отзыва): если агент не ответит, текст не пропадёт.
        const at = new Date().toISOString();
        await updateProgress(dir, body.course, (p) => ({
          ...p,
          explanations: { ...p.explanations, [body.step]: { text: body.text, at, cards: [] } },
        }));
        const prompt = buildExplainPrompt({
          course,
          step,
          stepFile: join(dir, subtopic, `${stepId}.json`),
          text: body.text,
        });
        const after = async ({ result }: { result: string }) => {
          const fb = parseExplain(result);
          await updateProgressAndCards(dir, body.course, (p, cards) => {
            const e = p.explanations[body.step];
            if (!e || e.at !== at) return { progress: p, cards }; // уже объяснил заново
            const now = new Date();
            const added = addCards(p, cards, fb.cards, { step: body.step, from: { kind: "explanation", at } }, now);
            const feedback = { correct: fb.correct, gaps: fb.gaps, at: now.toISOString() };
            return {
              progress: {
                ...added.progress,
                explanations: { ...added.progress.explanations, [body.step]: { ...e, feedback, cards: added.ids } },
              },
              cards: added.cards,
            };
          });
          return `## Верно\n${fb.correct}\n\n## Пробелы\n${fb.gaps}`;
        };
        return c.json<AgentJob>(jobs.start(body, { prompt, after }), 202);
      }
      if (body.kind === "notes") {
        const busy = jobs.busy(body);
        if (busy) throw new JobConflict(`уже идёт задача «${busy.title}»`);
        const [subtopic = "", stepId = ""] = body.step.split("/");
        const course = await loadCourse(body.course);
        const step = await loadStep(body.course, subtopic, stepId);
        const file = join(courseDir(body.course), KONSPEKT_FILE);
        const read = () => (existsSync(file) ? readFileSync(file, "utf8") : undefined);
        const titles = new Map(course.subtopics.flatMap((s) => s.steps.map((st) => [`${s.id}/${st.id}`, st.title])));
        const prompt = buildNotesPrompt({
          course,
          step,
          stepFile: join(courseDir(body.course), subtopic, `${stepId}.json`),
          konspektFile: file,
          written: konspektSteps(read() ?? "")
            .filter((k) => k !== body.step)
            .map((k) => titles.get(k) ?? k),
        });
        const after = async ({ result }: { result: string }) => {
          const section = result.trim();
          if (!section) throw new Error("агент вернул пустой раздел");
          const today = new Date().toISOString().slice(0, 10);
          await writeFile(file, upsertKonspekt(read(), course, body.step, section, today));
        };
        return c.json<AgentJob>(jobs.start(body, { prompt, after }), 202);
      }
      if (body.kind === "card") {
        const dir = courseDir(body.course);
        const read = await readJson(join(dir, "progress.json"), Progress, "progress.json");
        const asked = read.ok ? read.data.questions[body.question] : undefined;
        if (!asked?.answer) return fail(c, 422, { error: "у вопроса ещё нет ответа" });
        const making = jobs
          .list({ course: body.course })
          .some((j) => j.kind === "card" && j.status === "running" && j.question === body.question);
        if (asked.card || making) return fail(c, 409, { error: "карточка из этого вопроса уже есть" });
        const [subtopic = "", stepId = ""] = asked.step.split("/");
        const prompt = buildCardPrompt(await loadStep(body.course, subtopic, stepId), asked);
        const after = async ({ result }: { result: string }) => {
          const { cards: drafts } = extractCards(result, 1);
          if (!drafts.length) throw new Error("агент не дал карточку, попробуй ещё раз");
          await updateProgressAndCards(dir, body.course, (p, cards) => {
            const q = p.questions[body.question];
            if (!q || q.at !== asked.at || q.card) return { progress: p, cards };
            const from = { kind: "question" as const, at: q.at };
            const added = addCards(p, cards, drafts, { step: q.step, from }, new Date());
            const id = added.ids[0];
            if (!id) throw new Error("карточка не прошла проверку, попробуй ещё раз");
            const questions = [...added.progress.questions];
            questions[body.question] = { ...q, card: id };
            return { progress: { ...added.progress, questions }, cards: added.cards };
          });
        };
        return c.json<AgentJob>(jobs.start(body, { prompt, question: body.question, after }), 202);
      }
      if (body.kind !== "ask") return c.json<AgentJob>(jobs.start(body), 202);

      // Вопрос по слайду: записать вопрос → агент отвечает → ответ в тот же вопрос.
      const busy = jobs.busy(body);
      if (busy) throw new JobConflict(`уже идёт задача «${busy.title}»`);
      const [subtopic = "", stepId = ""] = body.step.split("/");
      const course = await loadCourse(body.course);
      const step = await loadStep(body.course, subtopic, stepId);
      if (body.slide !== undefined && body.slide >= step.slides.length) {
        return fail(c, 422, { error: `в шаге нет слайда ${body.slide + 1}` });
      }
      if (body.images?.some((n) => !existsSync(join(attachmentsDir(learningDir, body.course), n)))) {
        return fail(c, 422, { error: "картинка не найдена — вставь заново" });
      }
      const dir = courseDir(body.course);
      let index = -1;
      const progress = await updateProgress(dir, body.course, (p) => {
        const next = applyLearnerQuestion(p, body, new Date());
        index = next.questions.length - 1;
        return next;
      });
      const asked = progress.questions[index];
      const prompt = buildAskPrompt({
        course,
        step,
        stepFile: join(dir, subtopic, `${stepId}.json`),
        vaultDir: join(learningDir, ".."),
        slide: body.slide,
        text: body.text,
        quote: body.quote,
        quoteFrom: body.quoteFrom,
        quoteContext: body.quoteContext,
        images: body.images?.map((n) => join(attachmentsDir(learningDir, body.course), n)),
        progress,
      });
      const after = async ({ result }: { result: string }) => {
        const answer = result.trim();
        if (!answer) throw new Error("агент вернул пустой ответ");
        await updateProgress(dir, body.course, (p) => {
          const q = p.questions[index];
          // Вопрос мог уже получить ответ через /review — тогда не трогаем.
          if (!q || q.at !== asked?.at || q.text !== asked.text || q.answer) return p;
          const questions = [...p.questions];
          questions[index] = { ...q, answer, answeredAt: new Date().toISOString() };
          return { ...p, questions };
        });
        return answer;
      };
      return c.json<AgentJob>(jobs.start(body, { prompt, question: index, after }), 202);
    } catch (e) {
      if (e instanceof JobConflict) return fail(c, 409, { error: e.message });
      if (e instanceof MaterialError) return fail(c, 422, { error: e.message });
      if (e instanceof HttpFail) return fail(c, e.status, e.body);
      if (e instanceof InvalidProgressError) return fail(c, 422, { error: e.message, issues: e.issues });
      throw e;
    }
  });

  api.get("/agent/jobs/:jobId", (c) => {
    const job = agent?.jobs?.get(c.req.param("jobId"));
    return job ? c.json<AgentJob>(job) : fail(c, 404, { error: "нет такой задачи" });
  });

  api.delete("/agent/jobs/:jobId", (c) => {
    const id = c.req.param("jobId");
    const jobs = agent?.jobs;
    if (!jobs?.get(id)) return fail(c, 404, { error: "нет такой задачи" });
    jobs.cancel(id);
    return c.json<AgentJob>(jobs.get(id) as AgentJob);
  });

  api.get("/agent/jobs/:jobId/events", (c) => {
    const jobs = agent?.jobs;
    const id = c.req.param("jobId");
    const job = jobs?.get(id);
    if (!jobs || !job) return fail(c, 404, { error: "нет такой задачи" });
    return streamSSE(c, async (stream) => {
      // Подписка и снимок — синхронно подряд: между ними событий быть не может.
      const queue: { event: string; data: string }[] = [];
      let wake: (() => void) | undefined;
      let closed = false;
      const off = jobs.subscribe(id, (msg) => {
        queue.push({ event: msg.type, data: JSON.stringify(msg.type === "job" ? msg.job : msg.event) });
        if (msg.type === "job") closed = true;
        wake?.();
      });
      const snapshot = jobs.get(id) as AgentJob;
      if (snapshot.status !== "running") closed = true;
      stream.onAbort(() => {
        closed = true;
        wake?.();
      });
      try {
        await stream.writeSSE({ event: "job", data: JSON.stringify(snapshot) });
        while (true) {
          while (queue.length) await stream.writeSSE(queue.shift() as { event: string; data: string });
          if (closed) break;
          await new Promise<void>((r) => {
            wake = r;
          });
          wake = undefined;
        }
      } finally {
        off();
      }
    });
  });

  app.route("/api", api);
  // До статики: неизвестные /api/* не должны уходить в SPA-fallback.
  app.all("/api/*", (c) => fail(c, 404, { error: "нет такой ручки" }));

  if (staticDir) {
    // serveStatic ожидает путь относительно cwd.
    const root = relative(process.cwd(), staticDir) || ".";
    const indexHtml = join(staticDir, "index.html");
    app.use("*", serveStatic({ root }));
    // SPA: всё, что не файл, — index.html.
    app.get("*", (c) => (existsSync(indexHtml) ? c.html(readFileSync(indexHtml, "utf8")) : c.notFound()));
  }

  return app;
}
