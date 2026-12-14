/**
 * Боевой Runner: Claude Agent SDK (Claude Code как библиотека), работает локально.
 *
 * - Оплата — только через API (ключ или вход `ant`, см. credentials.ts); если SDK
 *   сообщает другой источник учётных данных, задача прерывается.
 * - Настройки Claude Code — отдельная папка .agent-home (только скилы lesson и review),
 *   CLAUDE.md vault — из cwd (settingSources "project").
 * - Каждый вызов инструмента проверяет guard.ts (PreToolUse-хук).
 */
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { type HookCallback, query } from "@anthropic-ai/claude-agent-sdk";
import { studyContext } from "../workspace.ts";
import { agentEnv, type CredentialSource } from "./credentials.ts";
import { checkTool, type GuardConfig } from "./guard.ts";
import type { Runner } from "./jobs.ts";

export type SdkRunnerOptions = {
  learningDir: string;
  /** Папка приложения (для npm --prefix). */
  appDir: string;
  credentials: CredentialSource;
  /** CLAUDE_CONFIG_DIR агента (prepareAgentHome). */
  configDir: string;
  model: string;
  /** Лимит стоимости одной задачи, $. */
  maxBudgetUsd: number;
  /** Где ещё агенту можно читать (код для курсов по кодовой базе). */
  extraReadRoots: string[];
};

const APPEND_PROMPT = (o: SdkRunnerOptions) => `
Ты запущен из плеера agentic-studying кнопкой, а не в терминале: собеседника нет.
Не задавай вопросов и не жди подтверждений — принимай разумное решение сам и коротко отметь его в отчёте.
${studyContext(o.appDir, o.learningDir)}
Файлы создавай и меняй только инструментом Write/Edit внутри ${o.learningDir} или во временной папке ${tmpdir()}.
Bash здесь только для чтения и npm-скриптов приложения: python, node, jq, heredoc и перенаправления
(\`>\`, \`<<\`) запрещены — не пробуй (исключение — скрипты pdf2md ровно так, как описано в задаче). JSON читай инструментом Read, нужное в нём ищи Grep; схема данных —
${o.appDir}/src/schema/*.ts, сводка курса — npm run -s lesson:context.
Финальный ответ — короткий отчёт в markdown (до 10 строк): его покажут в плеере.`;

const ANSWER_PROMPT = `
Ты запущен из плеера agentic-studying: ученик задал вопрос по уроку, собеседника кроме него нет.
Файлы не создавай и не меняй — только читай. Твой финальный ответ целиком покажут ученику под слайдом.`;

const SKILL_TOOLS = ["Read", "Grep", "Glob", "Write", "Edit", "Bash", "WebFetch", "WebSearch"];
const ANSWER_TOOLS = ["Read", "Grep", "Glob", "WebFetch", "WebSearch"];

export function guardConfig(o: SdkRunnerOptions): GuardConfig {
  const tmp = [tmpdir(), "/tmp", "/private/tmp"];
  const vault = dirname(o.learningDir);
  return {
    cwd: vault,
    readRoots: [vault, o.appDir, ...o.extraReadRoots, ...tmp].map((p) => resolve(p)),
    writeRoots: [o.learningDir, ...tmp].map((p) => resolve(p)),
    pdf2md: {
      scripts: [
        join(vault, ".claude", "skills", "pdf2md", "scripts"),
        join(o.configDir, "skills", "pdf2md", "scripts"),
      ],
      python: join(homedir(), ".cache", "pdf2md-venv", "bin", "python"),
    },
  };
}

const short = (s: string, n = 140) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function describeTool(name: string, input: Record<string, unknown>): string {
  const s = (k: string) => (typeof input[k] === "string" ? (input[k] as string) : "");
  const home = homedir();
  const p = (v: string) => v.replace(home, "~");
  switch (name) {
    case "Read":
      return `читаю ${p(s("file_path"))}`;
    case "Write":
      return `пишу ${p(s("file_path"))}`;
    case "Edit":
    case "MultiEdit":
      return `правлю ${p(s("file_path"))}`;
    case "Grep":
      return `ищу «${short(s("pattern"), 60)}»${s("path") ? ` в ${p(s("path"))}` : ""}`;
    case "Glob":
      return `ищу файлы ${s("pattern")}${s("path") ? ` в ${p(s("path"))}` : ""}`;
    case "Bash":
      return `$ ${short(p(s("command")))}`;
    case "WebFetch":
      return `открываю ${s("url")}`;
    case "WebSearch":
      return `ищу в сети «${short(s("query"), 80)}»`;
    case "Skill":
      return `скил ${s("skill") || s("command") || JSON.stringify(input).slice(0, 60)}`;
    default:
      return name;
  }
}

export function createSdkRunner(o: SdkRunnerOptions): Runner {
  const guard = guardConfig(o);

  return async ({ prompt, effort, mode, signal, onEvent, budgetUsd }) => {
    const tools = mode === "answer" ? ANSWER_TOOLS : SKILL_TOOLS;
    const abortController = new AbortController();
    const onAbort = () => abortController.abort();
    signal.addEventListener("abort", onAbort);

    const preToolUse: HookCallback = async (input) => {
      if (input.hook_event_name !== "PreToolUse") return {};
      const v = checkTool(input.tool_name, input.tool_input, guard);
      if (v.ok) return {};
      onEvent({ type: "info", text: `⛔ ${v.reason}` });
      return {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason: v.reason,
        },
      };
    };

    try {
      const cred = await o.credentials.get();
      const q = query({
        prompt,
        options: {
          abortController,
          cwd: guard.cwd,
          additionalDirectories: guard.readRoots.filter((r) => r !== guard.cwd),
          model: o.model,
          effort,
          maxBudgetUsd: budgetUsd ?? o.maxBudgetUsd,
          tools,
          allowedTools: tools,
          // pdf2md — скил из vault (project skills), им /lesson переводит PDF-материалы в markdown.
          skills: mode === "answer" ? [] : ["lesson", "review", "pdf2md"],
          // Всё, что не разрешено явно, — отказ без вопроса (спрашивать некого).
          permissionMode: "dontAsk",
          hooks: { PreToolUse: [{ hooks: [preToolUse] }] },
          settingSources: ["user", "project"],
          // MCP-серверы из моих настроек (todoist, obsidian…) агенту уроков не нужны.
          strictMcpConfig: true,
          persistSession: false,
          systemPrompt: {
            type: "preset",
            preset: "claude_code",
            append: mode === "answer" ? ANSWER_PROMPT : APPEND_PROMPT(o),
          },
          env: agentEnv(process.env, cred, o.configDir),
        },
      });

      for await (const m of q) {
        if (m.type === "system" && m.subtype === "init") {
          // С ключом источник — ANTHROPIC_API_KEY; с токеном ant — "none" (bearer-токен).
          const expected = cred.kind === "api-key" ? "ANTHROPIC_API_KEY" : "none";
          if (m.apiKeySource !== expected) {
            abortController.abort();
            throw new Error(`агент взял не те учётные данные (${m.apiKeySource}) — остановлено`);
          }
          onEvent({ type: "info", text: `модель ${m.model}` });
        } else if (m.type === "assistant" && m.parent_tool_use_id === null) {
          if (m.error) onEvent({ type: "error", text: `ошибка API: ${m.error}` });
          for (const block of m.message.content) {
            if (block.type === "text" && block.text.trim()) onEvent({ type: "text", text: block.text.trim() });
            else if (block.type === "tool_use")
              onEvent({ type: "tool", text: describeTool(block.name, block.input as Record<string, unknown>) });
          }
        } else if (m.type === "result") {
          if (m.subtype === "success" && !m.is_error) return { result: m.result, costUsd: m.total_cost_usd };
          const why =
            m.subtype === "success"
              ? m.result
              : m.subtype === "error_max_budget_usd"
                ? `превышен лимит $${budgetUsd ?? o.maxBudgetUsd} на задачу`
                : m.subtype === "error_max_turns"
                  ? "слишком много ходов"
                  : m.errors.join("; ") || m.subtype;
          const message =
            /OAuth token revoked/i.test(why) && cred.kind === "auth-token"
              ? "Anthropic отозвал токен. Выполни ant auth login и повтори задачу."
              : why;
          throw Object.assign(new Error(message), { costUsd: m.total_cost_usd });
        }
      }
      if (signal.aborted) return { result: "" };
      throw new Error("агент завершился без результата");
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  };
}
