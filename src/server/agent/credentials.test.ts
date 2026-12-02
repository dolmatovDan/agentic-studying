import { describe, expect, it } from "vitest";
import { agentEnv } from "./credentials.ts";

describe("agentEnv", () => {
  const base = {
    PATH: "/bin",
    ANTHROPIC_API_KEY: "old-key",
    CLAUDE_CODE_OAUTH_TOKEN: "subscription",
    ANTHROPIC_PROFILE: "work",
  };

  it("токен ant: чужие учётные данные убраны, своя папка настроек", () => {
    const env = agentEnv(base, { kind: "auth-token", value: "tok" }, "/app/.agent-home");
    expect(env).toMatchObject({ PATH: "/bin", ANTHROPIC_AUTH_TOKEN: "tok", CLAUDE_CONFIG_DIR: "/app/.agent-home" });
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined();
    expect(env.ANTHROPIC_PROFILE).toBeUndefined();
  });

  it("ключ", () => {
    const env = agentEnv(base, { kind: "api-key", value: "k" }, "/h");
    expect(env.ANTHROPIC_API_KEY).toBe("k");
    expect(env.ANTHROPIC_AUTH_TOKEN).toBeUndefined();
  });
});
