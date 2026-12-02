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

describe("pdf2md", () => {
  const scripts = join(home, "brain", ".claude", "skills", "pdf2md", "scripts");
  const python = join(home, ".cache", "pdf2md-venv", "bin", "python");
  const c: GuardConfig = { ...cfg, pdf2md: { scripts, python } };
  const sh = (command: string) => checkTool("Bash", { command }, c);

  it("venv.sh и скрипты скила с файлами в разрешённых папках", () => {
    ok(sh("sh .claude/skills/pdf2md/scripts/venv.sh"));
    ok(sh(`${python} ${scripts}/probe.py /tmp/up/slides.pdf`));
    ok(sh(`${python} .claude/skills/pdf2md/scripts/draft.py /tmp/up/slides.pdf /tmp/draft.md 1-20`));
    ok(
      sh(
        `${python} ${scripts}/crop.py /tmp/up/slides.pdf 3 ${home}/brain/learning/_materials/x/s.assets/p3.png 0,0,1,1 110`,
      ),
    );
  });

  it("скрипты через симлинк в .agent-home тоже разрешены", () => {
    const viaHome = join(home, "app", ".agent-home", "skills", "pdf2md", "scripts");
    const c2: GuardConfig = { ...cfg, pdf2md: { scripts: [scripts, viaHome], python } };
    ok(checkTool("Bash", { command: `sh ${viaHome}/venv.sh` }, c2));
    ok(checkTool("Bash", { command: `${python} ${viaHome}/probe.py /tmp/a.pdf` }, c2));
  });

  it("чужой python, чужие скрипты и запись вне learning/tmp — отказ", () => {
    bad(sh("python3 -c 'print(1)'"));
    bad(sh(`${python} -c 'import os'`));
    bad(sh(`${python} /tmp/evil.py /tmp/a.pdf`));
    bad(sh(`${python} ${scripts}/draft.py /tmp/a.pdf ${home}/brain/notes.md`));
    bad(sh(`${python} ${scripts}/probe.py /etc/secret.pdf`));
    bad(sh("sh /tmp/venv.sh"));
    bad(checkTool("Bash", { command: `${python} ${scripts}/probe.py /tmp/a.pdf` }, cfg));
  });
});
