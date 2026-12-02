import { cn } from "@/lib/utils";
import { Markdown } from "../content/Markdown.tsx";
import type { SlideOf } from "./types.ts";

export function TextSlide({ slide }: { slide: SlideOf<"text"> }) {
  return (
    <>
      <Markdown className="text-[1.08em] leading-relaxed text-text/90">{slide.body}</Markdown>
      {slide.cards && slide.cards.length > 0 && (
        <div className="mt-[18px] grid grid-cols-2 gap-3.5 max-sm:grid-cols-1">
          {slide.cards.map((card) => (
            <div
              key={card.title}
              className={cn(
                "rounded-[10px] border border-line bg-surface px-[18px] py-4",
                card.accent && "border-accent bg-accent-soft",
              )}
            >
              <h4 className="mb-1.5 text-[15px] font-semibold">{card.title}</h4>
              <Markdown className={cn("text-[15px]", card.accent ? "text-text" : "text-muted")}>{card.body}</Markdown>
            </div>
          ))}
        </div>
      )}
      {slide.footer && (
        <Markdown className="mt-5 border-l-[3px] border-accent/60 pl-4 text-[15px] text-muted [&_strong]:text-text">
          {slide.footer}
        </Markdown>
      )}
    </>
  );
}
