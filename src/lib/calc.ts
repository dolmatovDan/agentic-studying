/**
 * Безопасное вычисление арифметических выражений для калькулятора на слайде.
 * Поддерживает числа, переменные, `+ - * / ^`, унарный минус и скобки. Без eval.
 */

type Token = { t: "num"; v: number } | { t: "id"; v: string } | { t: "op"; v: string };

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  const re = /\s*(?:(\d+(?:\.\d+)?(?:e[+-]?\d+)?)|([a-zA-Z_]\w*)|([-+*/^()]))/y;
  let pos = 0;
  while (pos < src.length) {
    if (/^\s*$/.test(src.slice(pos))) break;
    re.lastIndex = pos;
    const m = re.exec(src);
    if (!m) throw new Error(`неожиданный символ в позиции ${pos}: «${src.slice(pos, pos + 10)}»`);
    if (m[1] !== undefined) out.push({ t: "num", v: Number(m[1]) });
    else if (m[2] !== undefined) out.push({ t: "id", v: m[2] });
    else out.push({ t: "op", v: m[3] as string });
    pos = re.lastIndex;
  }
  return out;
}

/** Разбирает выражение и возвращает функцию от значений переменных. */
export function compile(expression: string): {
  variables: Set<string>;
  evaluate: (vars: Record<string, number>) => number;
} {
  const tokens = tokenize(expression);
  const variables = new Set<string>();
  let i = 0;
  type Node = (vars: Record<string, number>) => number;

  const peek = () => tokens[i];
  const isOp = (v: string) => peek()?.t === "op" && peek()?.v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new Error(`ожидалось «${v}»`);
    i++;
  };

  // expr := term (('+'|'-') term)*
  const expr = (): Node => {
    let left = term();
    while (isOp("+") || isOp("-")) {
      const op = (tokens[i++] as Token).v;
      const l = left;
      const r = term();
      left = op === "+" ? (v) => l(v) + r(v) : (v) => l(v) - r(v);
    }
    return left;
  };
  // term := unary (('*'|'/') unary)*
  const term = (): Node => {
    let left = unary();
    while (isOp("*") || isOp("/")) {
      const op = (tokens[i++] as Token).v;
      const l = left;
      const r = unary();
      left = op === "*" ? (v) => l(v) * r(v) : (v) => l(v) / r(v);
    }
    return left;
  };
  // unary := '-' unary | power
  const unary = (): Node => {
    if (isOp("-")) {
      i++;
      const n = unary();
      return (v) => -n(v);
    }
    return power();
  };
  // power := atom ('^' unary)?   — правоассоциативно
  const power = (): Node => {
    const base = atom();
    if (isOp("^")) {
      i++;
      const exp = unary();
      return (v) => base(v) ** exp(v);
    }
    return base;
  };
  const atom = (): Node => {
    const tok = tokens[i++];
    if (!tok) throw new Error("выражение оборвалось");
    if (tok.t === "num") return () => tok.v;
    if (tok.t === "id") {
      variables.add(tok.v);
      return (v) => {
        const x = v[tok.v];
        if (x === undefined) throw new Error(`нет значения переменной ${tok.v}`);
        return x;
      };
    }
    if (tok.v === "(") {
      const n = expr();
      expect(")");
      return n;
    }
    throw new Error(`неожиданный «${tok.v}»`);
  };

  const root = expr();
  if (i < tokens.length) throw new Error(`лишний текст после выражения: «${(tokens[i] as Token).v}»`);
  return { variables, evaluate: root };
}
