import { describe, expect, it } from "vitest";
import type { Course } from "../../schema/index.ts";
import { konspektSteps, upsertKonspekt } from "./notes.ts";

const course = {
  id: "rust",
  title: "Rust",
  description: "Язык Rust",
  subtopics: [
    {
      id: "own",
      title: "Владение",
      summary: "",
      steps: [
        { id: "01", title: "Move", summary: "" },
        { id: "02", title: "Borrow", summary: "" },
        { id: "03", title: "Lifetimes", summary: "" },
      ],
    },
  ],
} as unknown as Course;

describe("konspekt.md", () => {
  it("новый файл — шапка и раздел", () => {
    const md = upsertKonspekt(undefined, course, "own/02", "## Borrow\nтекст", "2026-12-02");
    expect(md).toMatch(/^---\ntype: learning-konspekt\ncourse: rust\nupdated: 2026-12-02\n---/);
    expect(md).toContain("# Rust — конспект");
    expect(konspektSteps(md)).toEqual(["own/02"]);
  });

  it("порядок по плану, замена на месте, правки ученика сохраняются", () => {
    let md = upsertKonspekt(undefined, course, "own/03", "## Lifetimes", "2026-12-01");
    md = `${md}\nМоя заметка в конце\n`;
    md = upsertKonspekt(md, course, "own/01", "## Move", "2026-12-02");
    expect(konspektSteps(md)).toEqual(["own/01", "own/03"]);
    md = upsertKonspekt(md, course, "own/02", "## Borrow", "2026-12-02");
    expect(konspektSteps(md)).toEqual(["own/01", "own/02", "own/03"]);
    md = upsertKonspekt(md, course, "own/01", "## Move v2", "2026-12-03");
    expect(konspektSteps(md)).toEqual(["own/01", "own/02", "own/03"]);
    expect(md).toContain("## Move v2");
    expect(md).not.toContain("## Move\n");
    expect(md).toContain("Моя заметка в конце");
    expect(md).toContain("updated: 2026-12-03");
  });
});
