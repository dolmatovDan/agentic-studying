import { describe, expect, it } from "vitest";
import type { LectureDeck, LectureProgress } from "../schema/index.ts";
import { compareDue, type DueEntry, lectureDue, NEW_LECTURE_PER_DAY, schedule } from "./repetition.ts";

const now = new Date(2026, 11, 2, 12, 0);

describe("schedule", () => {
  it("верно — ×2, новый — 3 дня; частично — пополам; неверно — завтра", () => {
    expect(schedule(undefined, "k", "correct", now)).toMatchObject({ intervalDays: 3, due: "2026-12-05" });
    const item = { question: "k", reason: "scheduled", due: "2026-12-02", intervalDays: 4 };
    expect(schedule(item, "k", "correct", now)).toMatchObject({ intervalDays: 8, due: "2026-12-10" });
    expect(schedule(item, "k", "partial", now)).toMatchObject({ intervalDays: 2, reason: "partial" });
    expect(schedule(item, "k", "wrong", now)).toMatchObject({ intervalDays: 1, due: "2026-12-03", reason: "wrong" });
  });
});

const deck = (stem: string, n: number): LectureDeck => ({
  schemaVersion: 1,
  course: "os",
  stem,
  source: `lectures/os/${stem}.md`,
  title: stem,
  generatedAt: now.toISOString(),
  sections: {},
  questions: Array.from({ length: n }, (_, i) => ({
    id: `q${i + 1}`,
    type: "open" as const,
    prompt: "?",
    reference: "!",
    rubric: ["x"],
  })),
});

describe("lectureDue", () => {
  it("новые — не больше дневного лимита, с учётом уже начатых сегодня", () => {
    const empty: LectureProgress = { schemaVersion: 1, attempts: [], reviewQueue: [] };
    expect(lectureDue(empty, [deck("01-a", 8), deck("02-b", 8)], now)).toHaveLength(NEW_LECTURE_PER_DAY);
    const started: LectureProgress = {
      schemaVersion: 1,
      attempts: [{ question: "os/01-a/q1", at: now.toISOString(), answer: "x", result: "correct" }],
      reviewQueue: [{ question: "os/01-a/q1", reason: "scheduled", due: "2026-12-05", intervalDays: 3 }],
    };
    const due = lectureDue(started, [deck("01-a", 8), deck("02-b", 8)], now);
    expect(due).toHaveLength(NEW_LECTURE_PER_DAY - 1);
    expect(due.map((d) => d.key)).not.toContain("os/01-a/q1");
  });

  it("просроченные из очереди и вопросы удалённых колод пропускаются", () => {
    const p: LectureProgress = {
      schemaVersion: 1,
      attempts: [
        { question: "os/01-a/q1", at: "2026-11-01T10:00:00Z", answer: "x", result: "wrong" },
        { question: "os/09-gone/q1", at: "2026-11-01T10:00:00Z", answer: "x", result: "wrong" },
      ],
      reviewQueue: [
        { question: "os/01-a/q1", reason: "wrong", due: "2026-12-01", intervalDays: 1 },
        { question: "os/09-gone/q1", reason: "wrong", due: "2026-12-01", intervalDays: 1 },
      ],
    };
    const due = lectureDue(p, [deck("01-a", 1)], now);
    expect(due).toEqual([{ kind: "lecture", key: "os/01-a/q1", reason: "wrong", due: "2026-12-01", isNew: false }]);
  });
});

describe("compareDue", () => {
  it("уверенно неверные первыми, новые в конце", () => {
    const e = (reason: string, isNew = false): DueEntry =>
      isNew
        ? { kind: "lecture", key: reason, reason, due: "2026-12-02", isNew: true }
        : { kind: "course", course: "c", key: reason, reason, due: "2026-12-01", isNew: false };
    const sorted = [e("new", true), e("scheduled"), e("sure_wrong"), e("partial")].sort(compareDue);
    expect(sorted.map((x) => x.reason)).toEqual(["sure_wrong", "partial", "scheduled", "new"]);
  });
});
