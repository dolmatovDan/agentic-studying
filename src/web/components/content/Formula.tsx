import "katex/dist/katex.min.css";
import katex from "katex";
import { useMemo } from "react";
import { cn } from "@/lib/utils";

/** Формула TeX в display-режиме. Ошибка разбора показывается KaTeX красным, а не роняет слайд. */
export function Formula({ tex, className }: { tex: string; className?: string }) {
  const html = useMemo(
    () => katex.renderToString(tex, { displayMode: true, throwOnError: false, output: "htmlAndMathml" }),
    [tex],
  );
  return (
    <div
      className={cn(
        "my-[18px] overflow-x-auto rounded-xl bg-surface-2 p-[26px] text-center text-[1.35em] [&_.katex-display]:m-0",
        className,
      )}
      // biome-ignore lint/security/noDangerouslySetInnerHtml: разметка от KaTeX, trust выключен по умолчанию
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
