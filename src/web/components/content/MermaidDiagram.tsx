import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { mermaidTheme } from "./mermaid-theme.ts";

/** Mermaid тяжёлый: грузим лениво и один раз на всю страницу. */
let mermaidModule: Promise<typeof import("mermaid")> | undefined;
const loadMermaid = () => {
  mermaidModule ??= import("mermaid");
  return mermaidModule;
};

let renderCount = 0;

type State = { status: "loading" } | { status: "ok"; svg: string } | { status: "error"; message: string };

/** Диаграмма Mermaid в теме Studio. При ошибке рендера показывает сообщение и исходник. */
export function MermaidDiagram({ source, className }: { source: string; className?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<HTMLDivElement>(null);
  const baseId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let alive = true;
    const id = `mermaid-${baseId}-${++renderCount}`;
    setState({ status: "loading" });
    (async () => {
      try {
        const mermaid = (await loadMermaid()).default;
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: "strict",
          flowchart: { curve: "basis", nodeSpacing: 18, rankSpacing: 46 },
          ...mermaidTheme(hostRef.current ?? document.body),
        });
        const { svg } = await mermaid.render(id, source);
        if (alive) setState({ status: "ok", svg });
      } catch (e) {
        if (alive) setState({ status: "error", message: e instanceof Error ? e.message : String(e) });
      } finally {
        // При ошибке Mermaid оставляет в body временный узел с сообщением — убираем.
        document.getElementById(`d${id}`)?.remove();
        document.getElementById(id)?.remove();
      }
    })();
    return () => {
      alive = false;
    };
  }, [source, baseId]);

  useEffect(() => {
    if (svgRef.current) svgRef.current.innerHTML = state.status === "ok" ? state.svg : "";
  }, [state]);

  return (
    <div ref={hostRef} className={cn("mt-2.5 flex min-h-[300px] items-center justify-center", className)}>
      {state.status === "loading" && <div className="text-sm text-muted">Рисую диаграмму…</div>}
      {state.status === "error" && (
        <div className="w-full rounded-lg border border-bad/40 bg-bad-soft/40 p-4">
          <div className="mb-2 text-sm font-semibold text-bad">Не удалось нарисовать диаграмму</div>
          <div className="mb-3 text-sm text-muted">{state.message}</div>
          <pre className="overflow-x-auto rounded-md bg-surface-2 p-3 font-mono text-[13px] leading-normal text-text">
            {source}
          </pre>
        </div>
      )}
      <div
        ref={svgRef}
        className={cn(
          "w-full justify-center [&_svg]:h-auto [&_svg]:max-h-[56vh] [&_svg]:w-auto [&_svg]:max-w-full",
          state.status === "ok" ? "flex" : "hidden",
        )}
      />
    </div>
  );
}
