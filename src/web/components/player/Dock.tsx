import { useEffect, useRef } from "react";
import type { useSpeech } from "@/lib/speech.ts";
import { subtitleWindow } from "@/lib/speech-words.ts";
import { cn } from "@/lib/utils.ts";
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
  transcript,
  onToggleTranscript,
  askOpen,
  onAsk,
}: {
  speech: Speech;
  text: string;
  view: "slides" | "quiz";
  slide: number;
  slideCount: number;
  onPrev: () => void;
  onNext: () => void;
  onBackToSlides: () => void;
  /** Показан ли полный текст озвучки над панелью. */
  transcript: boolean;
  onToggleTranscript: () => void;
  /** Открыто ли поле вопроса по слайду. */
  askOpen: boolean;
  onAsk: () => void;
}) {
  const playing = speech.status === "playing";
  const isLast = slide === slideCount - 1;

  return (
    <footer className="col-span-full border-t border-line bg-surface">
      {transcript && <Transcript speech={speech} text={text} />}
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-[18px] px-5 py-2.5">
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
          <IconButton
            className={cn("text-xs", transcript && "border-accent text-text")}
            title="Текст озвучки (T)"
            aria-pressed={transcript}
            onClick={onToggleTranscript}
          >
            Текст
          </IconButton>
          {view === "slides" && (
            <IconButton
              className={cn("text-xs", askOpen && "border-accent text-text")}
              title="Задать вопрос по слайду (Q)"
              aria-pressed={askOpen}
              onClick={onAsk}
            >
              Спросить
            </IconButton>
          )}
        </div>

        {transcript ? (
          <div className="text-sm text-muted">Текст озвучки открыт выше · T — свернуть</div>
        ) : (
          <button
            type="button"
            onClick={onToggleTranscript}
            title="Показать весь текст (T)"
            className="min-w-0 cursor-pointer text-left"
          >
            <Subtitles speech={speech} text={text} />
          </button>
        )}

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

/** Полный текст озвучки; текущее слово подсвечено и прокручивается в зону видимости. */
function Transcript({ speech, text }: { speech: Speech; text: string }) {
  const active = speech.status !== "idle" ? speech.wordIndex : -1;
  const currentRef = useRef<HTMLSpanElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: прокрутка при смене текущего слова
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [active]);

  return (
    <div className="max-h-[28vh] overflow-y-auto border-b border-line px-5 py-3.5">
      <p className="mx-auto max-w-[900px] text-[15px] leading-relaxed text-muted">
        {speech.words.length === 0
          ? text
          : speech.words.map((w, i) => (
              <span key={`${w.start}`}>
                {i > 0 && " "}
                <span
                  ref={i === active ? currentRef : undefined}
                  className={cn(i === active && "rounded-[3px] bg-accent-soft text-text", i < active && "text-text")}
                >
                  {w.text}
                </span>
              </span>
            ))}
      </p>
    </div>
  );
}
