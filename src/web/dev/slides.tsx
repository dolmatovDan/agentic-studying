/**
 * Демо-страница для разработки: все слайды примера подряд, без плеера.
 * Открывается в dev-сервере по адресу /dev/slides.html. В прод-сборку не входит.
 */
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import step01 from "../../../examples/solana/program-types/01.json";
import step02 from "../../../examples/solana/program-types/02.json";
import { Step } from "../../schema/index.ts";
import { Markdown } from "../components/content/Markdown.tsx";
import { SlideView } from "../components/slides/SlideView.tsx";
import "../index.css";

const steps = [Step.parse(step02), Step.parse(step01)];

const MARKDOWN_SAMPLE = `Проверка **Markdown**: список, \`код\`, [ссылка](https://solana.com) и формулы.

- инлайн-формула $E = mc^2$ внутри текста;
- 1 SOL = $10^9$ lamports.

$$\\text{rent} = (128 + n) \\times 3480 \\times 2$$

| Поле | Тип |
|---|---|
| \`lamports\` | \`u64\` |
| \`owner\` | \`Pubkey\` |

\`\`\`ts
const x: number = 42; // блок кода через CodeBlock
\`\`\``;

function Demo() {
  const [choices, setChoices] = useState<Record<string, number>>({});
  return (
    <main className="mx-auto grid max-w-[900px] gap-10 px-8 py-9">
      {steps.map((step) => (
        <div key={step.id} className="grid gap-6">
          <h2 className="text-sm font-semibold tracking-wider text-muted uppercase">
            Шаг {step.id} · {step.title}
          </h2>
          {step.slides.map((slide) => {
            const key = `${step.id}/${slide.id}`;
            return (
              <SlideView
                key={key}
                slide={slide}
                pretestChoice={choices[key]}
                onPretestChoice={(i) => setChoices((c) => ({ ...c, [key]: i }))}
              />
            );
          })}
        </div>
      ))}
      <div className="grid gap-6">
        <h2 className="text-sm font-semibold tracking-wider text-muted uppercase">Markdown и ошибки</h2>
        <section className="rounded-xl bg-surface px-12 py-10 shadow-studio">
          <Markdown>{MARKDOWN_SAMPLE}</Markdown>
        </section>
        <SlideView
          slide={{
            id: "broken",
            kind: "diagram",
            kicker: "Фолбэк",
            title: "Сломанная диаграмма",
            mermaid: "flowchart LR\n  A --> (",
            narration: "-",
            sources: [{ kind: "code", label: "lib.rs", path: "programs/counter/src/lib.rs", lines: [9, 12] }],
          }}
          onPretestChoice={() => {}}
        />
      </div>
    </main>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("нет #root");
createRoot(root).render(
  <StrictMode>
    <Demo />
  </StrictMode>,
);
