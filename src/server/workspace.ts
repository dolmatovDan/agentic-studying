import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

export const appDir = resolve(import.meta.dirname, "../..");

export function loadWorkspace() {
  const envFile = join(appDir, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  return resolvePath(process.env.LEARNING_DIR || "learning", appDir);
}

export function resolvePath(value: string, base: string) {
  if (value === "~" || value.startsWith("~/")) return join(homedir(), value.slice(1));
  return resolve(base, value);
}

/** VAULT остаётся базой относительных ссылок на файлы, в том числе без Obsidian. */
export function studyContext(app: string, learning: string) {
  const root = dirname(learning);
  const profile = join(learning, "learner.md");
  const sources = [join(root, "lectures"), join(root, "llm_wiki", "wiki")].filter((path) =>
    statSync(path, { throwIfNoEntry: false })?.isDirectory(),
  );
  return [
    `APP = ${app}`,
    `LEARN = ${learning}`,
    `VAULT = ${root}`,
    statSync(profile, { throwIfNoEntry: false })?.isFile()
      ? `Профиль ученика: ${profile}. Учти его при подготовке урока.`
      : "Профиль ученика отсутствует. Подстрой объяснения под запрос и цели.",
    sources.length
      ? `Ищи дополнительные заметки только в этих папках: ${sources.join(", ")}.`
      : "Дополнительных заметок нет. Пропусти поиск по локальным конспектам и вики.",
    "Используй указанные пути. Настройки из .env уже применены сервером.",
  ].join("\n");
}
