import { describe, expect, it } from "vitest";
import { nextRate, pickRussianVoice, sentenceChunks, splitWords, subtitleWindow, wordIndexAt } from "./speech-words.ts";

describe("splitWords / wordIndexAt", () => {
  const text = "Главная идея.  Код и данные";
  const words = splitWords(text);

  it("слова с позициями", () => {
    expect(words.map((w) => w.text)).toEqual(["Главная", "идея.", "Код", "и", "данные"]);
    expect(words[2]).toEqual({ text: "Код", start: 15, end: 18 });
  });

  it("индекс слова по позиции символа", () => {
    expect(wordIndexAt(words, 0)).toBe(0);
    expect(wordIndexAt(words, 3)).toBe(0);
    expect(wordIndexAt(words, 8)).toBe(1);
    expect(wordIndexAt(words, 14)).toBe(1); // пробел перед словом — ещё предыдущее
    expect(wordIndexAt(words, 15)).toBe(2);
    expect(wordIndexAt(words, 999)).toBe(4);
    expect(wordIndexAt(words, -1)).toBe(-1);
    expect(wordIndexAt([], 0)).toBe(-1);
  });
});

describe("sentenceChunks", () => {
  const text = "Первая фраза. Вторая! А третья без точки";

  it("делит на фразы с позициями в исходном тексте", () => {
    const chunks = sentenceChunks(text);
    expect(chunks.map((c) => c.text)).toEqual(["Первая фраза.", "Вторая!", "А третья без точки"]);
    for (const c of chunks) expect(text.slice(c.start, c.start + c.text.length)).toBe(c.text);
  });

  it("начинает с середины текста", () => {
    const from = text.indexOf("Вторая");
    expect(sentenceChunks(text, from)).toEqual([
      { start: from, text: "Вторая!" },
      { start: text.indexOf("А третья"), text: "А третья без точки" },
    ]);
  });

  it("пустой остаток", () => {
    expect(sentenceChunks(text, text.length)).toEqual([]);
  });
});

describe("subtitleWindow", () => {
  const words = splitWords("a b c d e f g h i j");

  it("без текущего слова — весь текст", () => {
    expect(subtitleWindow(words, -1)).toEqual({
      clipped: false,
      before: "",
      current: "",
      after: "a b c d e f g h i j",
    });
  });

  it("текущее слово в начале", () => {
    expect(subtitleWindow(words, 1)).toEqual({ clipped: false, before: "a", current: "b", after: "c d e f g h i j" });
  });

  it("обрезает начало, оставляя keep слов перед текущим", () => {
    expect(subtitleWindow(words, 8, 3)).toEqual({ clipped: true, before: "f g h", current: "i", after: "j" });
  });
});

describe("скорость и голос", () => {
  it("скорость по кругу 0.75 → 1 → 1.25 → 1.5 → 0.75", () => {
    expect([0.75, 1, 1.25, 1.5].map(nextRate)).toEqual([1, 1.25, 1.5, 0.75]);
    expect(nextRate(3)).toBe(0.75);
  });

  it("русский голос, локальный предпочтительнее", () => {
    const voices = [
      { name: "en", lang: "en-US", localService: true },
      { name: "ru-net", lang: "ru-RU", localService: false },
      { name: "ru-local", lang: "ru_RU", localService: true },
    ];
    expect(pickRussianVoice(voices)?.name).toBe("ru-local");
    expect(pickRussianVoice(voices.slice(0, 1))).toBeUndefined();
  });
});
