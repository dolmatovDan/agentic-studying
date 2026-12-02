/**
 * Локальный сервер: API курсов, а в режиме `npm start` ещё и собранный фронтенд.
 *
 *   LEARNING_DIR=examples npm run dev
 *
 * Агент (кнопки «Сгенерировать шаг», «Проверить ответы»): вход `ant auth login`
 * или ANTHROPIC_API_KEY в .env. Необязательно в .env:
 *   AGENT_MODEL=claude-opus-5-5  AGENT_MAX_USD=3  AGENT_READ_ROOTS=~/code:~/work
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import type { AgentStatusResponse } from "../lib/api.ts";
import { findCredentials, prepareAgentHome } from "./agent/credentials.ts";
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

/** Расход агента по задачам — в папке приложения, не в vault. */
const usageFile = join(appDir, ".data", "agent-usage.jsonl");

const expand = (p: string) => (p === "~" || p.startsWith("~/") ? join(homedir(), p.slice(1)) : resolve(p));
const model = process.env.AGENT_MODEL || "claude-opus-5-5";
const { source, reason } = await findCredentials(process.env);
const status: AgentStatusResponse = source
  ? { configured: true, model, auth: source.label }
  : { configured: false, model, reason };
const pdf2mdSkill = (learning: string) => join(dirname(learning), ".claude", "skills", "pdf2md");
const maxBudgetUsd = Number(process.env.AGENT_MAX_USD ?? 3);
const jobs = source
  ? new JobManager({
      courseIds: () => listCourseIds(learningDir),
      usageFile,
      runner: createSdkRunner({
        learningDir,
        appDir,
        credentials: source,
        // pdf2md — скил из vault: им /lesson переводит PDF-материалы в markdown.
        configDir: prepareAgentHome(
          appDir,
          existsSync(pdf2mdSkill(learningDir)) ? { pdf2md: pdf2mdSkill(learningDir) } : {},
        ),
        model,
        maxBudgetUsd,
        extraReadRoots: (process.env.AGENT_READ_ROOTS ?? "~/code").split(":").filter(Boolean).map(expand),
      }),
    })
  : undefined;
console.log(source ? `агент: ${model}, ${source.label}` : `⚠ агент выключен: ${reason}`);

serve(
  { fetch: createApp({ learningDir, staticDir, agent: { jobs, status, maxBudgetUsd }, usageFile }).fetch, port },
  (info) => {
    console.log(`API: http://localhost:${info.port}/api  (курсы из ${learningDir})`);
  },
);
