/**
 * Учётные данные агента — всегда API (Console-организация, оплата по токенам),
 * никогда не вход в подписку claude.ai:
 *
 *   1. ANTHROPIC_API_KEY из .env, если задан;
 *   2. иначе вход через `ant auth login`: перед каждой задачей берём свежий токен
 *      `ant auth print-credentials --access-token` (CLI сам его обновляет).
 *
 * Чтобы Claude Code внутри SDK не подхватил сохранённый вход claude.ai, агент
 * работает с отдельной папкой настроек (CLAUDE_CONFIG_DIR = <приложение>/.agent-home),
 * где есть только скилы lesson и review.
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readlinkSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export type Credential = { kind: "api-key"; value: string } | { kind: "auth-token"; value: string };
export type CredentialSource = {
  /** Как показать в плеере. */
  label: string;
  get: () => Promise<Credential>;
};

async function antToken(): Promise<string> {
  const { stdout } = await run("ant", ["auth", "print-credentials", "--access-token"], { timeout: 20_000 });
  const token = stdout.trim();
  if (!token) throw new Error("ant не вернул токен — выполни `ant auth login`");
  return token;
}

/** Откуда брать учётные данные; undefined — агента включить нельзя (причина в reason). */
export async function findCredentials(env: NodeJS.ProcessEnv): Promise<{ source?: CredentialSource; reason?: string }> {
  const key = env.ANTHROPIC_API_KEY;
  if (key) return { source: { label: "API-ключ из .env", get: async () => ({ kind: "api-key", value: key }) } };
  try {
    await antToken();
    return {
      source: {
        label: "вход ant (Console)",
        get: async () => ({ kind: "auth-token", value: await antToken() }),
      },
    };
  } catch {
    return {
      reason:
        "нет учётных данных API: выполни `ant auth login` (или положи ANTHROPIC_API_KEY в .env) и перезапусти сервер",
    };
  }
}

/** Отдельная папка настроек Claude Code для агента: только нужные скилы, никаких входов. */
export function prepareAgentHome(appDir: string, extra: Record<string, string> = {}): string {
  const home = join(appDir, ".agent-home");
  const skills = join(home, "skills");
  mkdirSync(skills, { recursive: true });
  const targets: Record<string, string> = {
    lesson: join(appDir, "skills", "lesson"),
    review: join(appDir, "skills", "review"),
    ...extra,
  };
  for (const [name, target] of Object.entries(targets)) {
    const link = join(skills, name);
    let current: string | undefined;
    try {
      current = readlinkSync(link);
    } catch {}
    if (current === target) continue;
    if (current !== undefined || existsSync(link)) rmSync(link, { recursive: true, force: true });
    symlinkSync(target, link);
  }
  return home;
}

/** Окружение процесса Claude Code: чужие учётные данные убраны, наши — подставлены. */
export function agentEnv(
  base: NodeJS.ProcessEnv,
  cred: Credential,
  configDir: string,
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...base };
  for (const k of [
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_AUTH_TOKEN",
    "CLAUDE_CODE_OAUTH_TOKEN",
    "ANTHROPIC_PROFILE",
    "CODEX_API_KEY",
    "OPENAI_API_KEY",
  ])
    delete env[k];
  env[cred.kind === "api-key" ? "ANTHROPIC_API_KEY" : "ANTHROPIC_AUTH_TOKEN"] = cred.value;
  env.CLAUDE_CONFIG_DIR = configDir;
  env.CLAUDE_AGENT_SDK_CLIENT_APP = "agentic-studying/0.1";
  return env;
}
