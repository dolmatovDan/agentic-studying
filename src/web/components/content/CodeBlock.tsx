import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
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

const WRAP_KEY = "code-wrap";

/** Перенос длинных строк — общая настройка для всех блоков кода (запоминается). */
function useWrapPref(): [boolean, () => void] {
  const [wrap, setWrap] = useState(() => localStorage.getItem(WRAP_KEY) === "1");
  useEffect(() => {
    const sync = () => setWrap(localStorage.getItem(WRAP_KEY) === "1");
    window.addEventListener("code-wrap", sync);
    return () => window.removeEventListener("code-wrap", sync);
  }, []);
  const toggle = useCallback(() => {
    localStorage.setItem(WRAP_KEY, localStorage.getItem(WRAP_KEY) === "1" ? "0" : "1");
    window.dispatchEvent(new Event("code-wrap"));
  }, []);
  return [wrap, toggle];
}

/** Не влезает ли код по ширине и докручен ли он до правого края. */
function useOverflow(ref: React.RefObject<HTMLElement | null>, deps: unknown[]) {
  const [state, setState] = useState({ overflow: false, atEnd: true });
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const overflow = el.scrollWidth > el.clientWidth + 1;
    const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
    setState((s) => (s.overflow === overflow && s.atEnd === atEnd ? s : { overflow, atEnd }));
  }, [ref]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: пересчёт при смене содержимого
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, ...deps]);
  return { ...state, onScroll: measure };
}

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
  const [wrap, toggleWrap] = useWrapPref();
  const preRef = useRef<HTMLPreElement>(null);
  const { overflow, atEnd, onScroll } = useOverflow(preRef, [tokens, wrap]);

  return (
    <div className={cn("group relative overflow-hidden rounded-[10px] border border-line text-[13.5px]", className)}>
      {file && <div className="border-b border-line bg-surface-2 px-3.5 py-2 font-mono text-xs text-muted">{file}</div>}
      <div className="relative">
        {(overflow || wrap) && (
          <button
            type="button"
            onClick={toggleWrap}
            aria-pressed={wrap}
            title={wrap ? "Не переносить строки" : "Переносить длинные строки"}
            className={cn(
              "absolute top-2 right-2 z-10 rounded-md border border-white/15 bg-black/70 px-2 py-0.5 font-sans text-[11px] text-[#dbd7caee] backdrop-blur hover:bg-black/90",
              "opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100",
            )}
          >
            {wrap ? "без переноса" : "↩ перенос"}
          </button>
        )}
        {overflow && !wrap && !atEnd && (
          // Подсказка, что справа есть продолжение.
          <div
            className="pointer-events-none absolute top-0 right-0 bottom-0 w-14"
            style={{ background: `linear-gradient(to right, transparent, ${CODE_BG})` }}
          />
        )}
        <pre
          ref={preRef}
          onScroll={onScroll}
          className="m-0 overflow-x-auto py-4 font-mono leading-[1.55] text-[#dbd7caee] [scrollbar-color:#555_transparent] [scrollbar-width:thin]"
          style={{ background: CODE_BG }}
        >
          <code className={cn("block", !wrap && "min-w-max")}>
            {lines.map((line, i) => {
              const n = i + 1;
              const on = isLineHighlighted(n, ranges);
              return (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: строки кода не переупорядочиваются
                  key={i}
                  data-line={n}
                  className={cn(
                    "flex px-4 transition-colors duration-150",
                    on && "bg-accent/18 shadow-[inset_3px_0_0_var(--accent)]",
                  )}
                >
                  {lineNumbers && (
                    <span
                      className={cn(
                        "mr-4 inline-block flex-none text-right text-muted/50 select-none",
                        on && "text-muted",
                      )}
                      style={{ width: `${gutter}ch` }}
                    >
                      {n}
                    </span>
                  )}
                  <span className={cn("min-w-0", wrap ? "whitespace-pre-wrap break-all" : "whitespace-pre")}>
                    {line.length === 0 || (line.length === 1 && line[0]?.content === "")
                      ? "​"
                      : line.map((t, j) => (
                          // biome-ignore lint/suspicious/noArrayIndexKey: токены строки статичны
                          <span key={j} style={tokenStyle(t)}>
                            {t.content}
                          </span>
                        ))}
                  </span>
                </span>
              );
            })}
          </code>
        </pre>
      </div>
    </div>
  );
}
