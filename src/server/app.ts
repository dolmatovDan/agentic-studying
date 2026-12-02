import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { type Context, Hono } from "hono";
import { z } from "zod";
import type {
  ApiError,
  ApiIssue,
  CourseDetailResponse,
  CourseListResponse,
  CourseSummary,
  StepResponse,
} from "../lib/api.ts";
import { Course, Progress, Slug, Step, StepId } from "../schema/index.ts";
import { emptyProgress, generatedSteps, listCourseIds, readJson, summarize } from "./courses.ts";

export type AppOptions = {
  /** Абсолютный путь к папке с курсами. */
  learningDir: string;
  /** Папка собранного фронтенда. Если задана — сервер отдаёт его (режим `npm start`). */
  staticDir?: string;
};

const CourseParams = z.object({ id: Slug });
const StepParams = z.object({ id: Slug, subtopic: Slug, step: StepId });

const fail = (c: Context, status: 400 | 404 | 422, body: ApiError) => c.json(body, status);

/** Параметры пути проверяются схемой до обращения к файловой системе — это и есть защита от path traversal. */
function parseParams<T extends z.ZodType>(c: Context, schema: T): z.infer<T> | Response {
  const res = schema.safeParse(c.req.param());
  if (res.success) return res.data;
  const issues: ApiIssue[] = res.error.issues.map((i) => ({ path: i.path, message: i.message }));
  return fail(c, 400, { error: "некорректные параметры", issues });
}

export function createApp({ learningDir, staticDir }: AppOptions) {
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
    });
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
