import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { nextRate, pickRussianVoice, SPEECH_RATES, sentenceChunks, splitWords, wordIndexAt } from "./speech-words.ts";

export type SpeechStatus = "idle" | "playing" | "paused";

const RATE_KEY = "speech-rate";

function loadRate(): number {
  const r = Number(localStorage.getItem(RATE_KEY));
  return SPEECH_RATES.some((x) => x === r) ? r : 1;
}

function useRussianVoice(supported: boolean): SpeechSynthesisVoice | undefined {
  const [voice, setVoice] = useState<SpeechSynthesisVoice>();
  useEffect(() => {
    if (!supported) return;
    const pick = () => setVoice(pickRussianVoice(speechSynthesis.getVoices()));
    pick();
    speechSynthesis.addEventListener("voiceschanged", pick);
    return () => speechSynthesis.removeEventListener("voiceschanged", pick);
  }, [supported]);
  return voice;
}

/**
 * Озвучка текста через Web Speech API. Текст говорится по фразам; пауза запоминает
 * текущее слово и продолжает с него. Смена `text` останавливает озвучку.
 */
export function useSpeech(text: string) {
  const supported =
    typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
  const voice = useRussianVoice(supported);
  const words = useMemo(() => splitWords(text), [text]);
  const [status, setStatus] = useState<SpeechStatus>("idle");
  const [wordIndex, setWordIndex] = useState(-1);
  const [rate, setRate] = useState(loadRate);

  /** Номер текущего запуска: колбэки старых utterance его сверяют и молчат. */
  const session = useRef(0);
  /** Откуда продолжать после паузы (позиция символа). */
  const resumeAt = useRef(0);

  const cancel = useCallback(() => {
    session.current++;
    if (supported) speechSynthesis.cancel();
  }, [supported]);

  const speakFrom = useCallback(
    (from: number, r: number) => {
      cancel();
      const id = session.current;
      const chunks = sentenceChunks(text, from);
      if (chunks.length === 0) {
        setStatus("idle");
        return;
      }
      const alive = () => session.current === id;
      const finish = () => {
        setStatus("idle");
        setWordIndex(-1);
        resumeAt.current = 0;
      };
      chunks.forEach((chunk, i) => {
        const u = new SpeechSynthesisUtterance(chunk.text);
        u.lang = "ru-RU";
        u.rate = r;
        if (voice) u.voice = voice;
        const mark = (charIndex: number) => {
          if (!alive()) return;
          const wi = wordIndexAt(words, chunk.start + charIndex);
          resumeAt.current = words[wi]?.start ?? chunk.start;
          setWordIndex(wi);
        };
        u.onstart = () => mark(0);
        u.onboundary = (e) => {
          if (e.name && e.name !== "word") return;
          mark(e.charIndex);
        };
        if (i === chunks.length - 1) u.onend = () => alive() && finish();
        u.onerror = (e) => {
          if (!alive() || e.error === "interrupted" || e.error === "canceled") return;
          console.warn("озвучка:", e.error);
          cancel(); // остальные фразы из очереди не нужны
          finish();
        };
        speechSynthesis.speak(u);
      });
      // Chrome иногда «залипает» в паузе после cancel.
      speechSynthesis.resume();
      setStatus("playing");
    },
    [cancel, text, voice, words],
  );

  const stop = useCallback(() => {
    cancel();
    setStatus("idle");
    setWordIndex(-1);
    resumeAt.current = 0;
  }, [cancel]);

  // Новый текст (другой слайд) — озвучка останавливается.
  // biome-ignore lint/correctness/useExhaustiveDependencies: сброс именно по смене текста
  useEffect(() => stop, [text, stop]);

  const toggle = useCallback(() => {
    if (!supported) return;
    if (status === "playing") {
      cancel();
      setStatus("paused");
    } else {
      speakFrom(status === "paused" ? resumeAt.current : 0, rate);
    }
  }, [supported, status, cancel, speakFrom, rate]);

  const cycleRate = useCallback(() => {
    const r = nextRate(rate);
    setRate(r);
    localStorage.setItem(RATE_KEY, String(r));
    if (status === "playing") speakFrom(resumeAt.current, r);
  }, [rate, status, speakFrom]);

  return { supported, status, rate, words, wordIndex, toggle, stop, cycleRate };
}
