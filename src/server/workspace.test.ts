import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { studyContext } from "./workspace.ts";

it("источники и профиль определяются заново при создании каждого урока", () => {
  const root = mkdtempSync(join(tmpdir(), "study context-"));
  const learning = join(root, "my courses");
  try {
    expect(studyContext(root, learning)).not.toMatch(/lectures|llm_wiki|learner\.md/);
    mkdirSync(learning);
    writeFileSync(join(learning, "learner.md"), "Учусь с нуля");
    mkdirSync(join(root, "lectures"));
    const context = studyContext(root, learning);
    expect(context).toContain(join(learning, "learner.md"));
    expect(context).toContain(join(root, "lectures"));
    expect(context).not.toContain("llm_wiki");
    mkdirSync(join(root, "llm_wiki", "wiki"), { recursive: true });
    expect(studyContext(root, learning)).toContain(join(root, "llm_wiki", "wiki"));
  } finally {
    rmSync(root, { recursive: true });
  }
});
