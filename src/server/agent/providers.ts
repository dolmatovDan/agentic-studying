import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import type { AgentStatusResponse } from "../../lib/api.ts";
import { createCodexRunner } from "./codex-runner.ts";
import { findCredentials, prepareAgentHome } from "./credentials.ts";
import type { Runner } from "./jobs.ts";

type ProviderContext = {
  appDir: string;
  learningDir: string;
  extraReadRoots: string[];
  env: NodeJS.ProcessEnv;
};

type Connection = {
  status: AgentStatusResponse;
  runner?: Runner;
  maxBudgetUsd?: number;
};

type AgentProvider = (context: ProviderContext) => Promise<Connection>;

const codex: AgentProvider = async (context) => {
  const { env } = context;
  const model = env.CODEX_MODEL || "Codex (по умолчанию)";
  const run = promisify(execFile);
  let reason: string | undefined;
  try {
    await run("codex", env.CODEX_API_KEY ? ["--version"] : ["login", "status"], { env, timeout: 10000 });
  } catch (e) {
    reason =
      (e as NodeJS.ErrnoException).code === "ENOENT"
        ? "Установи Codex CLI (npm install -g @openai/codex) и перезапусти сервер"
        : "Проверь codex login status или задай CODEX_API_KEY и перезапусти сервер";
  }
  if (reason) return { status: { provider: "codex", configured: false, model, reason } };
  return {
    status: {
      provider: "codex",
      configured: true,
      model,
      auth: env.CODEX_API_KEY ? "API-ключ Codex" : "вход Codex CLI",
    },
    runner: createCodexRunner(context),
  };
};

const claude: AgentProvider = async ({ appDir, learningDir, extraReadRoots, env }) => {
  const model = env.CLAUDE_MODEL || env.AGENT_MODEL || "claude-opus-5-5";
  const { source, reason } = await findCredentials(env);
  if (!source) return { status: { provider: "claude", configured: false, model, reason } };
  const { createSdkRunner } = await import("./sdk-runner.ts");
  const maxBudgetUsd = Number(env.AGENT_MAX_USD ?? 3);
  const pdf2md = join(dirname(learningDir), ".claude", "skills", "pdf2md");
  return {
    status: { provider: "claude", configured: true, model, auth: source.label },
    maxBudgetUsd,
    runner: createSdkRunner({
      learningDir,
      appDir,
      extraReadRoots,
      model,
      maxBudgetUsd,
      credentials: source,
      configDir: prepareAgentHome(appDir, existsSync(pdf2md) ? { pdf2md } : {}),
    }),
  };
};

const providers = new Map<string, AgentProvider>(Object.entries({ codex, claude }));

export async function connectAgent(appDir: string, learningDir: string, env = process.env): Promise<Connection> {
  const name = env.AGENT_PROVIDER?.trim() || "codex";
  const provider = providers.get(name);
  if (!provider) {
    return {
      status: {
        provider: name,
        configured: false,
        model: "",
        reason: `Неизвестный AGENT_PROVIDER «${name}». Доступны: ${[...providers.keys()].join(", ")}`,
      },
    };
  }
  const extraReadRoots = (env.AGENT_READ_ROOTS ?? "~/code")
    .split(":")
    .filter(Boolean)
    .map((p) => (p === "~" || p.startsWith("~/") ? join(homedir(), p.slice(1)) : resolve(p)));
  return provider({ appDir, learningDir, extraReadRoots, env });
}
