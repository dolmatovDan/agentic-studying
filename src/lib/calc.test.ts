import { describe, expect, it } from "vitest";
import { compile } from "./calc.ts";

const ev = (expr: string, vars: Record<string, number> = {}) => compile(expr).evaluate(vars);

describe("calc: приоритеты", () => {
  it("умножение раньше сложения", () => {
    expect(ev("2 + 3 * 4")).toBe(14);
    expect(ev("2 * 3 + 4")).toBe(10);
  });
  it("деление и вычитание левоассоциативны", () => {
    expect(ev("10 - 4 - 3")).toBe(3);
    expect(ev("100 / 10 / 5")).toBe(2);
  });
  it("скобки меняют порядок", () => {
    expect(ev("(2 + 3) * 4")).toBe(20);
    expect(ev("((1))")).toBe(1);
  });
  it("числа с точкой и экспонентой", () => {
    expect(ev("1.5 * 2")).toBe(3);
    expect(ev("1e9 / 1e3")).toBe(1e6);
  });
});

describe("calc: степень", () => {
  it("правоассоциативна", () => {
    expect(ev("2 ^ 3 ^ 2")).toBe(512);
  });
  it("приоритет выше умножения", () => {
    expect(ev("2 * 3 ^ 2")).toBe(18);
  });
  it("отрицательный показатель", () => {
    expect(ev("2 ^ -1")).toBe(0.5);
  });
});

describe("calc: унарный минус", () => {
  it("перед числом и скобками", () => {
    expect(ev("-3 + 5")).toBe(2);
    expect(ev("-(2 + 3)")).toBe(-5);
    expect(ev("--4")).toBe(4);
  });
  it("слабее степени: -2^2 = -4", () => {
    expect(ev("-2 ^ 2")).toBe(-4);
  });
});

describe("calc: переменные", () => {
  it("собирает имена и подставляет значения", () => {
    const c = compile("lamports / 10 ^ 9 * price");
    expect([...c.variables].sort()).toEqual(["lamports", "price"]);
    expect(c.evaluate({ lamports: 2e9, price: 150 })).toBe(300);
  });
  it("ошибка, если значения нет", () => {
    expect(() => ev("x + 1")).toThrow(/нет значения переменной x/);
  });
});

describe("calc: ошибки разбора", () => {
  it.each([
    ["2 +", /оборвалось/],
    ["(1 + 2", /ожидалось «\)»/],
    ["1 + 2)", /лишний текст/],
    ["2 # 3", /неожиданный символ/],
    ["* 3", /неожиданный «\*»/],
    ["", /оборвалось/],
  ])("%s", (expr, msg) => {
    expect(() => compile(expr)).toThrow(msg);
  });
});
