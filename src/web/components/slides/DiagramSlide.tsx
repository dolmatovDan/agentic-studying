import { Markdown } from "../content/Markdown.tsx";
import { MermaidDiagram } from "../content/MermaidDiagram.tsx";
import type { SlideOf } from "./types.ts";

export function DiagramSlide({ slide }: { slide: SlideOf<"diagram"> }) {
  return (
    <>
      <MermaidDiagram source={slide.mermaid} />
      {slide.caption && (
        <Markdown className="mt-3.5 text-[15px] text-muted [&_strong]:text-text">{slide.caption}</Markdown>
      )}
    </>
  );
}
