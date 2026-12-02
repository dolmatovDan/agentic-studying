/**
 * Локальный сервер: API курсов, а в режиме `npm start` ещё и собранный фронтенд.
 *
 *   LEARNING_DIR=examples npm run dev
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";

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

serve({ fetch: createApp({ learningDir, staticDir }).fetch, port }, (info) => {
  console.log(`API: http://localhost:${info.port}/api  (курсы из ${learningDir})`);
});
