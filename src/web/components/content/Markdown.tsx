import "katex/dist/katex.min.css";
import type { Element } from "hast";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { cn } from "@/lib/utils";
import { CodeBlock } from "./CodeBlock.tsx";

const remarkPlugins = [remarkGfm, remarkMath];
const rehypePlugins = [rehypeKatex];

/** Текст и язык из hast-узла `<pre><code class="language-x">…</code></pre>`. */
function fencedCode(pre: Element | undefined): { code: string; lang: string } {
  const code = pre?.children.find((c): c is Element => c.type === "element" && c.tagName === "code");
  const cls = code?.properties.className;
  const lang = (Array.isArray(cls) ? cls : [])
    .map(String)
    .find((c) => c.startsWith("language-"))
    ?.slice("language-".length);
  const text = (code?.children ?? []).map((c) => (c.type === "text" ? c.value : "")).join("");
  return { code: text, lang: lang ?? "text" };
}

const components: Components = {
  p: ({ node: _, ...props }) => <p className="mb-3.5 last:mb-0" {...props} />,
  a: ({ node: _, ...props }) => (
    <a
      className="text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent"
      target="_blank"
      rel="noreferrer"
      {...props}
    />
  ),
  strong: ({ node: _, ...props }) => <strong className="font-semibold text-text" {...props} />,
  ul: ({ node: _, ...props }) => <ul className="mb-3.5 list-disc space-y-1 pl-6 last:mb-0" {...props} />,
  ol: ({ node: _, ...props }) => <ol className="mb-3.5 list-decimal space-y-1 pl-6 last:mb-0" {...props} />,
  li: ({ node: _, ...props }) => <li className="marker:text-muted" {...props} />,
  h1: ({ node: _, ...props }) => <h3 className="mt-5 mb-2 text-[1.15em] font-semibold first:mt-0" {...props} />,
  h2: ({ node: _, ...props }) => <h3 className="mt-5 mb-2 text-[1.1em] font-semibold first:mt-0" {...props} />,
  h3: ({ node: _, ...props }) => <h4 className="mt-4 mb-2 font-semibold first:mt-0" {...props} />,
  blockquote: ({ node: _, ...props }) => (
    <blockquote className="mb-3.5 border-l-3 border-line pl-4 text-muted last:mb-0" {...props} />
  ),
  hr: () => <hr className="my-5 border-line" />,
  table: ({ node: _, ...props }) => (
    <div className="mb-3.5 overflow-x-auto last:mb-0">
      <table className="w-full border-collapse text-[0.92em]" {...props} />
    </div>
  ),
  th: ({ node: _, ...props }) => (
    <th className="border-b border-line px-3 py-1.5 text-left font-semibold text-text" {...props} />
  ),
  td: ({ node: _, ...props }) => <td className="border-b border-line px-3 py-1.5" {...props} />,
  // Инлайн-код. Блочный перехватывает `pre` ниже и рисует через CodeBlock.
  code: ({ node: _, className, ...props }) => (
    <code
      className={cn("rounded-[5px] bg-surface-2 px-[0.35em] py-[0.1em] font-mono text-[0.86em] text-text", className)}
      {...props}
    />
  ),
  pre: ({ node }) => {
    const { code, lang } = fencedCode(node);
    return <CodeBlock code={code} lang={lang} className="mb-3.5 last:mb-0" />;
  },
};

/**
 * Markdown урока: GFM и формулы KaTeX (`$…$`, `$$…$$`). Сырой HTML не рендерится.
 * Цвет текста наследуется — так карточки и заметки задают свой (например, `text-muted`).
 */
export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn("break-words [&_.katex-display]:my-3 [&_.katex-display]:overflow-x-auto", className)}>
      <ReactMarkdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={components} skipHtml>
        {children}
      </ReactMarkdown>
    </div>
  );
}
