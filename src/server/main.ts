/**
 * Локальный сервер: API курсов, а в режиме `npm start` ещё и собранный фронтенд.
 *
 *   LEARNING_DIR=examples npm run dev
 *
 * Агент (кнопки «Сгенерировать шаг», «Проверить ответы»): ключ в .env —
 *   ANTHROPIC_API_KEY=sk-ant-…   (обязательно)
 *   AGENT_MODEL=claude-opus-5-5  AGENT_MAX_USD=3  AGENT_READ_ROOTS=~/code:~/work
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import type { AgentStatusResponse } from "../lib/api.ts";
import { JobManager } from "./agent/jobs.ts";
import { createSdkRunner } from "./agent/sdk-runner.ts";
import { createApp } from "./app.ts";
import { listCourseIds } from "./courses.ts";

const appDir = resolve(import.meta.dirname, "../..");
const envFile = join(appDir, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

function resolveLearningDir(value = process.env.LEARNING_DIR): string {
  if (!value) return join(homedir(), "brain", "learning");
  if (value === "~" || value.startsWith("~/")) return join(homedir(), value.slice(1));
  return resolve(value);
}

const learningDir = resolveLearningDir();
const port = Number(process.env.PORT ?? 8787);
const staticDir = process.env.NODE_ENV === "production" ? resolve("dist/web") : undefined;

if (!existsSync(learningDir)) console.warn(`⚠ LEARNING_DIR не существует: ${learningDir}`);
if (staticDir && !existsSync(staticDir))
  console.warn(`⚠ нет собранного фронтенда в ${staticDir} — сначала npm run build`);

const expand = (p: string) => (p === "~" || p.startsWith("~/") ? join(homedir(), p.slice(1)) : resolve(p));
const model = process.env.AGENT_MODEL || "claude-opus-5-5";
const apiKey = process.env.ANTHROPIC_API_KEY;
const status: AgentStatusResponse = apiKey
  ? { configured: true, model }
  : {
      configured: false,
      model,
      reason: "нет ANTHROPIC_API_KEY — добавь ключ в .env в папке приложения и перезапусти сервер",
    };
const jobs = apiKey
  ? new JobManager({
      courseIds: () => listCourseIds(learningDir),
      runner: createSdkRunner({
        learningDir,
        appDir,
        apiKey,
        model,
        maxBudgetUsd: Number(process.env.AGENT_MAX_USD ?? 3),
        extraReadRoots: (process.env.AGENT_READ_ROOTS ?? "~/code").split(":").filter(Boolean).map(expand),
      }),
    })
  : undefined;
if (!apiKey) console.warn("⚠ агент выключен: нет ANTHROPIC_API_KEY (см. .env.example)");

serve({ fetch: createApp({ learningDir, staticDir, agent: { jobs, status } }).fetch, port }, (info) => {
  console.log(`API: http://localhost:${info.port}/api  (курсы из ${learningDir})`);
});
