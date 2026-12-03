import type { ReactNode } from "react";
import type { Slide, Source } from "../../../schema/index.ts";
import { Markdown } from "../content/Markdown.tsx";

function SourceItem({ source }: { source: Source }) {
  if (source.kind === "web") {
    return (
      <a
        href={source.url}
        target="_blank"
        rel="noreferrer"
        className="underline-offset-2 hover:text-text hover:underline"
      >
        {source.label}
      </a>
    );
  }
  const lines = source.kind === "code" && source.lines ? `:${source.lines[0]}–${source.lines[1]}` : "";
  return (
    <span className="font-mono" title={source.label}>
      {source.path}
      {lines}
    </span>
  );
}

/** Карточка слайда: kicker, заголовок, содержимое и «Источник: …» внизу справа. */
export function SlideFrame({ slide, children }: { slide: Slide; children: ReactNode }) {
  const sources = slide.sources;
  return (
    <section
      className="relative rounded-xl bg-surface px-12 pt-10 pb-12 shadow-studio max-sm:px-6 max-sm:pt-7"
      data-slide-kind={slide.kind}
    >
      {slide.kicker && (
        <div className="mb-2.5 flex items-center gap-2.5 text-xs font-semibold tracking-[0.08em] text-accent uppercase">
          {slide.kicker}
        </div>
      )}
      <h1 className="mb-[22px] text-[1.9rem] leading-[1.15] font-[650] tracking-[-0.01em]">{slide.title}</h1>
      {slide.lead && <Markdown className="mb-6 text-[1.08em] leading-relaxed text-text/90">{slide.lead}</Markdown>}
      {children}
      {sources.length > 0 && (
        <div className="absolute right-5 bottom-3.5 left-12 flex flex-wrap justify-end gap-x-1.5 text-right text-xs text-muted">
          <span>Источник:</span>
          {sources.map((s, i) => (
            <span key={`${s.kind}:${s.label}`}>
              <SourceItem source={s} />
              {i < sources.length - 1 && ","}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
