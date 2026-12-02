import type { useSpeech } from "@/lib/speech.ts";
import { subtitleWindow } from "@/lib/speech-words.ts";
import { IconButton, NavButton } from "./ui.tsx";

type Speech = ReturnType<typeof useSpeech>;

export function Dock({
  speech,
  text,
  view,
  slide,
  slideCount,
  onPrev,
  onNext,
  onBackToSlides,
}: {
  speech: Speech;
  text: string;
  view: "slides" | "quiz";
  slide: number;
  slideCount: number;
  onPrev: () => void;
  onNext: () => void;
  onBackToSlides: () => void;
}) {
  const playing = speech.status === "playing";
  const isLast = slide === slideCount - 1;

  return (
    <footer className="col-span-full grid grid-cols-[auto_1fr_auto] items-center gap-[18px] border-t border-line bg-surface px-5 py-2.5">
      <div className="flex items-center gap-3">
        <span title={speech.supported ? undefined : "Браузер не поддерживает озвучку (Web Speech API)"}>
          <button
            type="button"
            disabled={!speech.supported}
            onClick={speech.toggle}
            title={speech.supported ? "Озвучка (пробел)" : undefined}
            aria-label={playing ? "Пауза" : "Озвучить"}
            className="grid size-[38px] flex-none cursor-pointer place-items-center rounded-full bg-accent text-sm text-white disabled:cursor-default disabled:opacity-40"
          >
            {playing ? "❚❚" : "▶"}
          </button>
        </span>
        <IconButton
          className="text-xs"
          title="Скорость озвучки"
          disabled={!speech.supported}
          onClick={speech.cycleRate}
        >
          {speech.rate}×
        </IconButton>
      </div>

      <Subtitles speech={speech} text={text} />

      <div className="flex items-center gap-2">
        {view === "slides" ? (
          <>
            <span className="text-[11px] text-muted">← →</span>
            <NavButton disabled={slide === 0} onClick={onPrev}>
              Назад
            </NavButton>
            <span className="min-w-[52px] text-center text-[13px] text-muted">
              {slide + 1} из {slideCount}
            </span>
            <NavButton primary onClick={onNext}>
              {isLast ? "К квизу →" : "Далее"}
            </NavButton>
          </>
        ) : (
          <NavButton onClick={onBackToSlides}>← К слайдам</NavButton>
        )}
      </div>
    </footer>
  );
}

function Subtitles({ speech, text }: { speech: Speech; text: string }) {
  const active = speech.status !== "idle" && speech.wordIndex >= 0;
  const w = subtitleWindow(speech.words, active ? speech.wordIndex : -1);
  return (
    <div className="min-w-0 truncate text-sm text-muted" aria-live="off">
      {active ? (
        <>
          {w.clipped && "… "}
          {w.before} <span className="rounded-[3px] bg-accent-soft text-text">{w.current}</span> {w.after}
        </>
      ) : (
        text
      )}
    </div>
  );
}
