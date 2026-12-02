import { describe, expect, it } from "vitest";
import { compile } from "../../../lib/calc.ts";
import { formatCalcResult, formatNumber } from "./calc-format.ts";

// ru-RU разделяет разряды неразрывным пробелом; в тестах сравниваем с обычным.
const plain = (s: string) => s.replace(/[  ]/g, " ");

describe("formatNumber", () => {
  it("разряды через пробел, без дробной части у больших чисел", () => {
    expect(plain(formatNumber(997440))).toBe("997 440");
    expect(plain(formatNumber(1234567.89))).toBe("1 234 568");
  });

  it("запятая и до двух знаков у средних чисел", () => {
    expect(formatNumber(12.3456)).toBe("12,35");
    expect(formatNumber(42)).toBe("42");
  });

  it("мелкие числа — до шести знаков", () => {
    expect(formatNumber(0.00099744)).toBe("0,000997");
    expect(formatNumber(0)).toBe("0");
  });

  it("отрицательные и нечисла", () => {
    expect(plain(formatNumber(-1500))).toBe("-1 500");
    expect(formatNumber(-0.0000001)).toBe("0");
    expect(formatNumber(Number.NaN)).toBe("—");
    expect(formatNumber(Number.POSITIVE_INFINITY)).toBe("—");
  });
});

describe("formatCalcResult", () => {
  it("подставляет результат в шаблон", () => {
    expect(plain(formatCalcResult("{result} lamports", 997440))).toBe("997 440 lamports");
    expect(formatCalcResult("≈ {result} SOL ({result})", 0.5)).toBe("≈ 0,5 SOL (0,5)");
  });

  it("работает вместе с калькулятором из примера", () => {
    const { evaluate } = compile("(128 + bytes) * 3480 * 2");
    expect(plain(formatCalcResult("{result} lamports", evaluate({ bytes: 16 })))).toBe("1 002 240 lamports");
  });
});
