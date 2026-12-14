/**
 * Локальный сервер: API курсов, а в режиме `npm start` ещё и собранный фронтенд.
 *
 *   LEARNING_DIR=examples npm run dev
 *
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { JobManager } from "./agent/jobs.ts";
import { connectAgent } from "./agent/providers.ts";
import { createApp } from "./app.ts";
import { listCourseIds } from "./courses.ts";
import { appDir, loadWorkspace } from "./workspace.ts";

const learningDir = loadWorkspace();
const port = Number(process.env.PORT ?? 8787);
const staticDir = process.env.NODE_ENV === "production" ? join(appDir, "dist/web") : undefined;

if (staticDir && !existsSync(staticDir))
  console.warn(`⚠ нет собранного фронтенда в ${staticDir} — сначала npm run build`);

/** Расход агента по задачам — в папке приложения, не в vault. */
const usageFile = join(appDir, ".data", "agent-usage.jsonl");

const { runner, status, maxBudgetUsd } = await connectAgent(appDir, learningDir);
const jobs = runner
  ? new JobManager({ runner, courseIds: () => listCourseIds(learningDir), usageFile, provider: status.provider })
  : undefined;
console.log(
  status.configured
    ? `агент: ${status.provider}, ${status.model}, ${status.auth}`
    : `⚠ агент выключен: ${status.reason}`,
);

serve(
  { fetch: createApp({ learningDir, staticDir, agent: { jobs, status, maxBudgetUsd }, usageFile }).fetch, port },
  (info) => {
    console.log(`API: http://localhost:${info.port}/api  (курсы из ${learningDir})`);
  },
);
