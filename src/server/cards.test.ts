import { describe, expect, it } from "vitest";
import { Progress } from "../schema/index.ts";
import { parseExplain } from "./agent/explain.ts";
import { addCards, emptyCards, extractCards, removeCard } from "./cards.ts";

const block = [
  "=== КАРТОЧКА ===",
  "ВОПРОС: Почему программа в Solana не хранит своё состояние?",
  "ЭТАЛОН: Код и данные разделены: состояние лежит в отдельных аккаунтах.",
  "КРИТЕРИИ:",
  "- код и данные разделены",
  "- состояние в аккаунтах данных",
  "=== КОНЕЦ ===",
].join("\n");

describe("extractCards: блок карточки в ответе агента", () => {
  it("есть блок — вырезается из ответа, карточка разобрана", () => {
    const r = extractCards(`Ответ про **loader**.\n\n${block}\n`, 1);
    expect(r.text).toBe("Ответ про **loader**.");
    expect(r.cards).toEqual([
      {
        prompt: "Почему программа в Solana не хранит своё состояние?",
        reference: "Код и данные разделены: состояние лежит в отдельных аккаунтах.",
        rubric: ["код и данные разделены", "состояние в аккаунтах данных"],
      },
    ]);
  });

  it("нет блока — ответ как есть, карточки нет", () => {
    expect(extractCards("  Просто ответ.\n\n---\nещё абзац  ", 1)).toEqual({
      text: "Просто ответ.\n\n---\nещё абзац",
      cards: [],
    });
  });

  it("маркер «карточки нет» вырезается", () => {
    expect(extractCards("Кнопка справа сверху.\n\n=== КАРТОЧКИ НЕТ ===", 1)).toEqual({
      text: "Кнопка справа сверху.",
      cards: [],
    });
  });

  it("битый блок: без конца или без критериев — вырезается, карточки нет", () => {
    const noEnd = extractCards("Ответ.\n\n=== КАРТОЧКА ===\nВОПРОС: что-то\nЭТАЛОН: э", 1);
    expect(noEnd).toEqual({ text: "Ответ.", cards: [] });
    const noRubric = extractCards("Ответ.\n=== КАРТОЧКА ===\nВОПРОС: в\nЭТАЛОН: э\n=== КОНЕЦ ===\nХвост.", 1);
    expect(noRubric).toEqual({ text: "Ответ.\n\nХвост.", cards: [] });
  });

  it("жирные метки, многострочный эталон, обёртка в ```, лимит карточек", () => {
    const fancy = [
      "Ответ.",
      "---",
      "```",
      "=== КАРТОЧКА ===",
      "**ВОПРОС:** Что такое PDA?",
      "**ЭТАЛОН:** Адрес без ключа.",
      "Его выводят из seeds.",
      "**КРИТЕРИИ:**",
      "1. нет приватного ключа",
      "2) выводится из seeds",
      "=== КОНЕЦ ===",
      "```",
      block,
    ].join("\n");
    const r = extractCards(fancy, 1);
    expect(r.text).toBe("Ответ.");
    expect(r.cards).toEqual([
      {
        prompt: "Что такое PDA?",
        reference: "Адрес без ключа.\nЕго выводят из seeds.",
        rubric: ["нет приватного ключа", "выводится из seeds"],
      },
    ]);
    expect(extractCards(fancy, 2).cards).toHaveLength(2);
  });
});

describe("addCards / removeCard", () => {
  const now = new Date(2026, 11, 3, 12);
  const progress = Progress.parse({
    schemaVersion: 1,
    course: "c",
    questions: [{ step: "a/01", text: "?", at: "2026-12-03T09:00:00Z", answer: "x", card: "x-00000001" }],
    explanations: { "a/01": { text: "т", at: "2026-12-03T09:00:00Z", cards: ["x-00000001", "x-00000002"] } },
  });

  it("карточка — в хранилище и в очередь на завтра; удаление убирает всё", () => {
    const ids = ["x-00000001", "x-00000001", "x-00000002"];
    const added = addCards(
      progress,
      emptyCards("c"),
      extractCards(block, 1).cards,
      { step: "a/01", from: { kind: "question", at: "2026-12-03T09:00:00Z" } },
      now,
      () => ids.shift() as string,
    );
    expect(added.ids).toEqual(["x-00000001"]);
    expect(added.cards.cards[0]).toMatchObject({ id: "x-00000001", step: "a/01", question: { id: "x-00000001" } });
    expect(added.progress.reviewQueue).toEqual([
      { question: "a/01/x-00000001", reason: "question", due: "2026-12-04", intervalDays: 1 },
    ]);

    const removed = removeCard(added.progress, added.cards, "x-00000001");
    expect(removed.cards.cards).toEqual([]);
    expect(removed.progress.reviewQueue).toEqual([]);
    expect(removed.progress.questions[0]?.card).toBeUndefined();
    expect(removed.progress.explanations["a/01"]?.cards).toEqual(["x-00000002"]);
    expect(() => removeCard(removed.progress, removed.cards, "x-00000001")).toThrow(/нет/);
  });

  it("без черновиков — те же объекты (cards.json не пишется)", () => {
    const store = emptyCards("c");
    const r = addCards(progress, store, [], { step: "a/01", from: { kind: "question", at: now.toISOString() } }, now);
    expect(r.cards).toBe(store);
    expect(r.progress).toBe(progress);
  });
});

describe("parseExplain", () => {
  it("разделы и карточки", () => {
    const fb = parseExplain(`## Верно\n- суть верна\n\n## Пробелы\nНе сказал про rent.\n\n${block}`);
    expect(fb).toMatchObject({ correct: "- суть верна", gaps: "Не сказал про rent." });
    expect(fb.cards).toHaveLength(1);
  });

  it("не в формате — ошибка", () => {
    expect(() => parseExplain("Хорошее объяснение!")).toThrow(/не в формате/);
  });
});
