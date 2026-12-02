/**
 * ЗАГЛУШКА. Владелец — агент «render»: заменить на react-markdown + remark-gfm +
 * remark-math + rehype-katex. Сигнатуру не менять: компонент используют плеер и квиз.
 */
export function Markdown({ children, className }: { children: string; className?: string }) {
  return (
    <div className={className} style={{ whiteSpace: "pre-wrap" }}>
      {children}
    </div>
  );
}
