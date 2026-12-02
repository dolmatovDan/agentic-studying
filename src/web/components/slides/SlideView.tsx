import type { Slide } from "../../../schema/index.ts";
import { CodeSlide } from "./CodeSlide.tsx";
import { DiagramSlide } from "./DiagramSlide.tsx";
import { FormulaSlide } from "./FormulaSlide.tsx";
import { PretestSlide } from "./PretestSlide.tsx";
import { SlideFrame } from "./SlideFrame.tsx";
import { TextSlide } from "./TextSlide.tsx";

export type SlideViewProps = {
  slide: Slide;
  /** Выбранный вариант в pretest-слайде (если уже выбран). */
  pretestChoice?: number;
  onPretestChoice: (option: number) => void;
};

/** Карточка слайда целиком: kicker, заголовок, содержимое по виду слайда, источник. */
export function SlideView({ slide, pretestChoice, onPretestChoice }: SlideViewProps) {
  return (
    <SlideFrame slide={slide}>
      <SlideBody slide={slide} pretestChoice={pretestChoice} onPretestChoice={onPretestChoice} />
    </SlideFrame>
  );
}

function SlideBody({ slide, pretestChoice, onPretestChoice }: SlideViewProps) {
  switch (slide.kind) {
    case "pretest":
      return <PretestSlide slide={slide} choice={pretestChoice} onChoice={onPretestChoice} />;
    case "text":
      return <TextSlide slide={slide} />;
    case "diagram":
      return <DiagramSlide slide={slide} />;
    case "code":
      return <CodeSlide slide={slide} />;
    case "formula":
      return <FormulaSlide slide={slide} />;
  }
}
