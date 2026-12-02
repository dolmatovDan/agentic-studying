import { describe, expect, it } from "vitest";
import { isLineHighlighted, lineRangeLabel, splitLines } from "./code-lines.ts";

describe("isLineHighlighted", () => {
  it("включает обе границы диапазона", () => {
    const ranges = [[9, 12]] as const;
    expect([8, 9, 10, 12, 13].map((l) => isLineHighlighted(l, ranges))).toEqual([false, true, true, true, false]);
  });

  it("диапазон из одной строки", () => {
    expect(isLineHighlighted(3, [[3, 3]])).toBe(true);
    expect(isLineHighlighted(4, [[3, 3]])).toBe(false);
  });

  it("несколько диапазонов и пустой список", () => {
    const ranges = [
      [1, 2],
      [5, 6],
    ] as const;
    expect([1, 3, 6].map((l) => isLineHighlighted(l, ranges))).toEqual([true, false, true]);
    expect(isLineHighlighted(1, [])).toBe(false);
  });
});

describe("lineRangeLabel", () => {
  it("одна строка и диапазон", () => {
    expect(lineRangeLabel([3, 3])).toBe("строка 3");
    expect(lineRangeLabel([9, 12])).toBe("строки 9–12");
  });
});

describe("splitLines", () => {
  it("убирает завершающий перевод строки и нормализует CRLF", () => {
    expect(splitLines("a\r\nb\n")).toEqual(["a", "b"]);
    expect(splitLines("a\n\nb")).toEqual(["a", "", "b"]);
    expect(splitLines("")).toEqual([""]);
  });
});
