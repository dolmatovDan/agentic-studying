import { useState } from "react";
import { cn } from "@/lib/utils";
import { CodeBlock } from "../content/CodeBlock.tsx";
import { lineRangeLabel } from "../content/code-lines.ts";
import { Markdown } from "../content/Markdown.tsx";
import type { SlideOf } from "./types.ts";

/** Код слева, аннотации справа. Наведение (или фокус) на аннотацию подсвечивает её строки. */
export function CodeSlide({ slide }: { slide: SlideOf<"code"> }) {
  const [active, setActive] = useState<number | null>(null);
  const activeRange = active === null ? undefined : slide.annotations[active]?.lines;
  const hasAnnos = slide.annotations.length > 0;

  // Ширину берём у самого слайда (container query): с открытой панелью справа он уже окна.
  // Узко — код на всю ширину, аннотации под ним; широко — рядом.
  return (
    <div className="@container">
      <div className={cn("grid items-start gap-5", hasAnnos && "@4xl:grid-cols-[1.35fr_1fr]")}>
        <CodeBlock
          code={slide.code}
          lang={slide.lang}
          file={slide.file}
          highlight={activeRange ? [activeRange] : []}
          lineNumbers
          className="min-w-0"
        />
        {hasAnnos && (
          <ul className="grid gap-2.5 @xl:@max-4xl:grid-cols-2">
            {slide.annotations.map((a, i) => (
              <li
                key={`${a.lines[0]}-${a.lines[1]}-${a.title}`}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive((cur) => (cur === i ? null : cur))}
                className={cn(
                  "cursor-default rounded-lg border border-line px-3.5 py-2.5 text-[14.5px] leading-[1.45] transition-colors duration-150",
                  active === i && "border-accent bg-accent-soft",
                )}
              >
                <span className="font-mono text-[11px] text-muted">{lineRangeLabel(a.lines)}</span>
                <b className="mb-0.5 block font-semibold">{a.title}</b>
                <Markdown>{a.body}</Markdown>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
