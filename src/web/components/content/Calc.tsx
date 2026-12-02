import { useId, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { compile } from "../../../lib/calc.ts";
import type { Slide } from "../../../schema/index.ts";
import { formatCalcResult, formatNumber } from "./calc-format.ts";
import { Markdown } from "./Markdown.tsx";

export type CalcSpec = NonNullable<Extract<Slide, { kind: "formula" }>["calc"]>;

type CalcProps = { calc: CalcSpec; className?: string };

/** Калькулятор под формулой: слайдер на каждую переменную и результат по шаблону `format`. */
export function Calc({ calc, className }: CalcProps) {
  const id = useId();
  const [values, setValues] = useState<Record<string, number>>(() =>
    Object.fromEntries(calc.variables.map((v) => [v.name, v.value])),
  );

  const compiled = useMemo(() => {
    try {
      return { ok: true as const, ...compile(calc.expression) };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  }, [calc.expression]);

  let output: string;
  try {
    output = compiled.ok ? formatCalcResult(calc.format, compiled.evaluate(values)) : `ошибка: ${compiled.error}`;
  } catch (e) {
    output = `ошибка: ${e instanceof Error ? e.message : String(e)}`;
  }

  return (
    <div className={cn("mt-[18px]", className)}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-[15px]">
        {calc.variables.map((v) => (
          <label key={v.name} htmlFor={`${id}-${v.name}`} className="flex flex-wrap items-center gap-3">
            <span>{v.label}:</span>
            <input
              id={`${id}-${v.name}`}
              type="range"
              min={v.min}
              max={v.max}
              step={v.step}
              value={values[v.name] ?? v.value}
              onChange={(e) => setValues((s) => ({ ...s, [v.name]: Number(e.target.value) }))}
              className="w-[220px] accent-accent"
            />
            <span className="min-w-[3ch] font-mono text-sm tabular-nums">
              {formatNumber(values[v.name] ?? v.value)}
            </span>
          </label>
        ))}
        <span className="flex items-center gap-2">
          <span className="text-muted">→</span>
          <output className={cn("font-bold tabular-nums", compiled.ok ? "text-accent" : "text-bad")}>{output}</output>
        </span>
      </div>
      {calc.hint && (
        <Markdown className="mt-[18px] rounded-lg bg-surface-2 px-4 py-3 text-[15px] text-muted">{calc.hint}</Markdown>
      )}
    </div>
  );
}
