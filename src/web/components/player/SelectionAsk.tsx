import { type RefObject, useEffect, useState } from "react";
import type { QuoteContext } from "../../../lib/api.ts";

const MAX_QUOTE = 2000;
const CONTEXT = 160;

/** Цитата: текст, откуда она и где именно стоит. */
export type Quote = { text: string; from: QuoteFrom } & QuoteContext;

const BLOCK = "p,li,pre,blockquote,td,th,h1,h2,h3,h4,figcaption,[data-question]";

/** Текст диапазона от начала/до конца узла. */
function textBetween(node: Node, start: boolean, at: { node: Node; offset: number }): string {
  const r = document.createRange();
  r.selectNodeContents(node);
  if (start) r.setEnd(at.node, at.offset);
  else r.setStart(at.node, at.offset);
  return r.toString();
}

const elementOf = (n: Node) => (n instanceof Element ? n : n.parentElement);

/** Строки кода в выделении: текст с переносами и номера строк блока. */
function codeSelection(range: Range, pre: Element) {
  const lines = [...pre.querySelectorAll<HTMLElement>("[data-line]")].filter((l) => range.intersectsNode(l));
  if (!lines.length) return undefined;
  const text = lines
    .map((l) => {
      // Текст строки без номера в гуттере (последний span — сам код).
      const content = l.lastElementChild ?? l;
      const r = document.createRange();
      r.selectNodeContents(content);
      if (content.contains(range.startContainer)) r.setStart(range.startContainer, range.startOffset);
      if (content.contains(range.endContainer)) r.setEnd(range.endContainer, range.endOffset);
      return r.toString().replace(/\u200b/g, "");
    })
    .join("\n");
  const first = Number(lines[0]?.dataset.line);
  const last = Number(lines.at(-1)?.dataset.line);
  return { text, lines: [first, last] as [number, number] };
}

/** Выделение внутри контейнера: текст (код — с переносами) и где он стоит. */
export function readSelection(container: HTMLElement | null): Omit<Quote, "from"> | undefined {
  const sel = window.getSelection();
  if (!container || !sel || sel.isCollapsed || sel.rangeCount === 0) return undefined;
  const range = sel.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) return undefined;

  const startEl = elementOf(range.startContainer);
  const pre = startEl?.closest("pre");
  const code = pre?.contains(range.endContainer) ? codeSelection(range, pre) : undefined;
  const text = (code?.text ?? sel.toString().replace(/\s+\n/g, "\n")).trim().slice(0, MAX_QUOTE);
  if (!text) return undefined;

  const out: Omit<Quote, "from"> = { text };
  if (code && pre) {
    const blocks = [...container.querySelectorAll("pre")];
    out.lines = code.lines;
    out.block = blocks.indexOf(pre) + 1;
    out.blocks = blocks.length;
  } else {
    // Пара предложений вокруг — чтобы короткую или повторяющуюся цитату можно было найти.
    const startBlock = startEl?.closest(BLOCK) ?? container;
    const endBlock = elementOf(range.endContainer)?.closest(BLOCK) ?? container;
    const before = textBetween(startBlock, true, { node: range.startContainer, offset: range.startOffset });
    const after = textBetween(endBlock, false, { node: range.endContainer, offset: range.endOffset });
    if (before.trim()) out.before = before.replace(/\s+/g, " ").slice(-CONTEXT).trimStart();
    if (after.trim()) out.after = after.replace(/\s+/g, " ").slice(0, CONTEXT).trimEnd();
  }
  const q = startEl?.closest<HTMLElement>("[data-question]")?.dataset.question;
  if (q !== undefined) out.question = Number(q);
  return out;
}

/** Выделенный текст внутри контейнера (или undefined). */
export function selectedTextIn(container: HTMLElement | null): string | undefined {
  return readSelection(container)?.text;
}

/** Точка конца выделения (там, где отпустили мышь или курсор клавиатуры). */
function selectionEnd(): { x: number; y: number } | undefined {
  const sel = window.getSelection();
  if (!sel?.focusNode) return undefined;
  const r = document.createRange();
  r.setStart(sel.focusNode, sel.focusOffset);
  r.collapse(true);
  const rect = r.getClientRects()[0] ?? r.getBoundingClientRect();
  if (!rect || (rect.x === 0 && rect.y === 0)) return undefined;
  return { x: rect.right, y: rect.bottom };
}

export type QuoteFrom = "slide" | "answer";
export type QuoteArea = { ref: RefObject<HTMLElement | null>; from: QuoteFrom };

/** Выделение в одной из областей: цитата, откуда она и где стоит. */
export function selectedQuote(areas: QuoteArea[]): Quote | undefined {
  for (const a of areas) {
    const q = readSelection(a.ref.current);
    if (q) return { ...q, from: a.from };
  }
  return undefined;
}

/**
 * Маленькая кнопка «?» у конца выделенного текста — на слайде или в ответах панели.
 * Нажатие передаёт цитату в поле вопроса.
 */
export function SelectionAsk({ areas, onAsk }: { areas: QuoteArea[]; onAsk: (quote: Quote) => void }) {
  const [at, setAt] = useState<{ x: number; y: number; quote: Quote }>();

  // biome-ignore lint/correctness/useExhaustiveDependencies: области — стабильные ref-ы
  useEffect(() => {
    let pointer: { x: number; y: number } | undefined;
    const show = () => {
      const q = selectedQuote(areas);
      const p = pointer ?? selectionEnd();
      setAt(q && p ? { ...p, quote: q } : undefined);
    };
    // Мышь: кнопка там, где отпустили. Клавиатура (Shift+стрелки): у конца выделения.
    const onUp = (e: MouseEvent) => {
      pointer = { x: e.clientX, y: e.clientY };
      setTimeout(show, 0);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.shiftKey || e.key === "Shift") {
        pointer = undefined;
        show();
      }
    };
    const onChange = () => {
      if (!selectedQuote(areas)) setAt(undefined);
    };
    const hide = () => setAt(undefined);
    document.addEventListener("mouseup", onUp);
    document.addEventListener("keyup", onKeyUp);
    document.addEventListener("selectionchange", onChange);
    // Прокрутка любой области (capture ловит scroll вложенных элементов) прячет кнопку.
    document.addEventListener("scroll", hide, { passive: true, capture: true });
    return () => {
      document.removeEventListener("mouseup", onUp);
      document.removeEventListener("keyup", onKeyUp);
      document.removeEventListener("selectionchange", onChange);
      document.removeEventListener("scroll", hide, { capture: true });
    };
  }, []);

  if (!at) return null;
  return (
    <button
      type="button"
      // mousedown не должен снимать выделение до клика
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        onAsk(at.quote);
        window.getSelection()?.removeAllRanges();
        setAt(undefined);
      }}
      title="Спросить про выделенное (Q)"
      aria-label="Спросить про выделенное"
      style={{ left: Math.min(at.x + 8, window.innerWidth - 40), top: Math.min(at.y + 8, window.innerHeight - 40) }}
      className="fixed z-50 grid size-8 place-items-center rounded-full bg-accent text-[15px] font-bold text-white shadow-studio hover:scale-105 hover:opacity-95"
    >
      ?
    </button>
  );
}
