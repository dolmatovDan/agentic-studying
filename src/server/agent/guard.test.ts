import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkBash, checkTool, type GuardConfig } from "./guard.ts";

const home = homedir();
const cfg: GuardConfig = {
  cwd: join(home, "brain"),
  readRoots: [join(home, "brain"), join(home, "code"), "/tmp"],
  writeRoots: [join(home, "brain", "learning"), "/tmp"],
};
const ok = (v: { ok: boolean }) => expect(v.ok).toBe(true);
const bad = (v: { ok: boolean }) => expect(v.ok).toBe(false);

describe("checkTool", () => {
  it("чтение — только в readRoots", () => {
    ok(checkTool("Read", { file_path: "~/brain/lectures/x.md" }, cfg));
    ok(checkTool("Read", { file_path: "lectures/x.md" }, cfg)); // относительно cwd
    ok(checkTool("Grep", { pattern: "x" }, cfg));
    bad(checkTool("Read", { file_path: "~/.ssh/id_ed25519" }, cfg));
    bad(checkTool("Grep", { pattern: "x", path: "/etc" }, cfg));
    bad(checkTool("Read", { file_path: "~/brain/../.ssh/id" }, cfg));
    bad(checkTool("Read", { file_path: "~/brainstorm/x" }, cfg)); // префикс, но не папка
  });

  it("запись — только в writeRoots", () => {
    ok(checkTool("Write", { file_path: "~/brain/learning/git/objects/02.json", content: "" }, cfg));
    ok(checkTool("Write", { file_path: "/tmp/results.json", content: "" }, cfg));
    bad(checkTool("Write", { file_path: "~/brain/CLAUDE.md", content: "" }, cfg));
    bad(checkTool("Edit", { file_path: "~/code/agentic-studying/src/x.ts" }, cfg));
    bad(checkTool("Write", { content: "" }, cfg));
  });

  it("прочие инструменты", () => {
    ok(checkTool("WebFetch", { url: "https://docs.solana.com" }, cfg));
    ok(checkTool("Skill", { skill: "lesson" }, cfg));
    bad(checkTool("Agent", {}, cfg));
  });
});

describe("checkBash", () => {
  it("разрешённое", () => {
    for (const c of [
      "npm --prefix /Users/x/code/agentic-studying run -s validate -- ~/brain/learning/git",
      "npm --prefix /a run -s lesson:context -- ~/brain/learning/git objects/02",
      "npm run -s review:pending -- ~/brain/learning/solana",
      "ls ~/brain/lectures | head -20",
      "find ~/brain -name '*.md' -maxdepth 2",
      "grep -rn 'PDA' ~/brain/llm_wiki 2>/dev/null",
      "git -C ~/code/proj log --oneline -5",
      "git -C ~/code/proj rev-parse HEAD",
      "sed -n 1,40p ~/brain/x.md",
      "mkdir -p ~/brain/learning/new-course/basics",
      "cd ~/brain && ls",
    ])
      ok(checkBash(c, cfg));
  });

  it("запрещённое", () => {
    for (const c of [
      "rm -rf ~/brain",
      "echo x > ~/brain/CLAUDE.md",
      "cat $(echo /etc/passwd)",
      "find ~/brain -name x -delete",
      "find . -exec rm {} ;",
      "sed -i s/a/b/ file",
      "git -C ~/code/proj commit -m x",
      "git push",
      "npm install left-pad",
      "npm run -s build",
      "mkdir -p ~/code/evil",
      "curl https://example.com",
      "ls && rm x",
      "FOO=1 ls",
      "python3 -c 'print(1)'",
    ])
      bad(checkBash(c, cfg));
  });
});
