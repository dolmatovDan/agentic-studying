import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "./Markdown.tsx";

const render = (children: string, lecture = true) =>
  renderToStaticMarkup(createElement(Markdown, { children, lecture }));

describe("ссылки внутри конспекта", () => {
  it("связывает оглавление и упоминания в тексте с заголовком без смены маршрута", () => {
    const html = render("1. [[#6. Pack-файлы|Pack-файлы]]\n\nСм. [[#6. Pack-файлы]].\n\n## 6. **Pack-файлы**");
    expect(html).toMatch(/<button[^>]*data-jump="0"[^>]*>Pack-файлы<\/button>/);
    expect(html).toMatch(/<button[^>]*data-jump="0"[^>]*>6\. Pack-файлы<\/button>/);
    expect(html).toContain('data-section="0"');
    expect(html).not.toContain("[[");
    expect(html).not.toContain("href=");
  });

  it("оставляет подпись для отсутствующего раздела, сохраняет код и внешние ссылки", () => {
    const html = render("## Git\n\n[[#Нет|Архив]] и `[[#Git]]` [видео](https://example.org)");
    expect(html).toContain("Архив и");
    expect(html).toContain("[[#Git]]</code>");
    expect(html).toContain('href="https://example.org"');
    expect(html).not.toContain("data-jump");
    expect(render("## Git\n\n[[#Git]]", false)).toContain("[[#Git]]");
  });
});
