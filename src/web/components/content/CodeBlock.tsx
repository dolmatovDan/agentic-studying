import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { isLineHighlighted, type LineRange, splitLines } from "./code-lines.ts";

/** Тёмная тема Shiki под Studio и фон блока кода, как в прототипе. */
const SHIKI_THEME = "vitesse-dark";
const CODE_BG = "#121212";

type Token = { content: string; color?: string; fontStyle?: number };

/** Shiki тяжёлый: грузим лениво и один раз на всю страницу. */
let shikiModule: Promise<typeof import("shiki")> | undefined;
const loadShiki = () => {
  shikiModule ??= import("shiki");
  return shikiModule;
};

async function highlight(code: string, lang: string): Promise<Token[][] | null> {
  const shiki = await loadShiki();
  const known = lang in shiki.bundledLanguages || lang in shiki.bundledLanguagesAlias;
  if (!known) return null;
  const { tokens } = await shiki.codeToTokens(code, { lang: lang as never, theme: SHIKI_THEME });
  return tokens;
}

// Биты fontStyle в Shiki: 1 — курсив, 2 — жирный, 4 — подчёркивание.
const tokenStyle = (t: Token): React.CSSProperties => ({
  color: t.color,
  fontStyle: t.fontStyle && t.fontStyle & 1 ? "italic" : undefined,
  fontWeight: t.fontStyle && t.fontStyle & 2 ? 600 : undefined,
  textDecoration: t.fontStyle && t.fontStyle & 4 ? "underline" : undefined,
});

export type CodeBlockProps = {
  code: string;
  /** Язык Shiki: rust, ts, go, python, … Неизвестный язык показывается без подсветки. */
  lang: string;
  /** Имя файла в шапке блока. */
  file?: string;
  /** Подсветить строки: диапазоны [с, по], нумерация с 1. */
  highlight?: readonly LineRange[];
  /** Номера строк слева. */
  lineNumbers?: boolean;
  className?: string;
};

export function CodeBlock({
  code,
  lang,
  file,
  highlight: ranges = [],
  lineNumbers = false,
  className,
}: CodeBlockProps) {
  const [tokens, setTokens] = useState<Token[][] | null>(null);

  useEffect(() => {
    let alive = true;
    setTokens(null);
    highlight(splitLines(code).join("\n"), lang)
      .then((t) => alive && setTokens(t))
      .catch((e: unknown) => console.error("Shiki:", e));
    return () => {
      alive = false;
    };
  }, [code, lang]);

  // Пока Shiki грузится (или язык неизвестен) — те же строки без цвета, чтобы вёрстка не прыгала.
  const lines: Token[][] = tokens ?? splitLines(code).map((l) => [{ content: l }]);
  const gutter = String(lines.length).length;

  return (
    <div className={cn("overflow-hidden rounded-[10px] border border-line text-[13.5px]", className)}>
      {file && <div className="border-b border-line bg-surface-2 px-3.5 py-2 font-mono text-xs text-muted">{file}</div>}
      <pre
        className="m-0 overflow-x-auto py-4 font-mono leading-[1.55] text-[#dbd7caee]"
        style={{ background: CODE_BG }}
      >
        <code className="block min-w-max">
          {lines.map((line, i) => {
            const n = i + 1;
            const on = isLineHighlighted(n, ranges);
            return (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: строки кода не переупорядочиваются
                key={i}
                data-line={n}
                className={cn(
                  "block px-4 transition-colors duration-150",
                  on && "bg-accent/18 shadow-[inset_3px_0_0_var(--accent)]",
                )}
              >
                {lineNumbers && (
                  <span
                    className={cn("mr-4 inline-block text-right text-muted/50 select-none", on && "text-muted")}
                    style={{ width: `${gutter}ch` }}
                  >
                    {n}
                  </span>
                )}
                {line.length === 0 || (line.length === 1 && line[0]?.content === "")
                  ? "​"
                  : line.map((t, j) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: токены строки статичны
                      <span key={j} style={tokenStyle(t)}>
                        {t.content}
                      </span>
                    ))}
              </span>
            );
          })}
        </code>
      </pre>
    </div>
  );
}
