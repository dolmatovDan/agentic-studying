import type { Root } from "mdast";
import { findAndReplace } from "mdast-util-find-and-replace";
import { toString as nodeText } from "mdast-util-to-string";
import { visit } from "unist-util-visit";

const normalize = (text: string) => text.normalize().trim().replace(/\s+/g, " ").toLowerCase();

/** Ссылки [[#раздел|подпись]] внутри конспекта. Hash занят маршрутом плеера. */
export function lectureLinks() {
  return (tree: Root) => {
    const sections = new Map<string, string>();
    visit(tree, "heading", (heading) => {
      const title = normalize(nodeText(heading));
      if (sections.has(title)) return;
      const key = String(sections.size);
      sections.set(title, key);
      heading.data ??= {};
      heading.data.hProperties = { ...heading.data.hProperties, "data-section": key, tabIndex: -1 };
    });

    findAndReplace(
      tree,
      [
        /\[\[#([^\]\n|]+)(?:\|([^\]\n]*))?\]\]/g,
        (_, title: string, alias?: string) => {
          const value = alias?.trim() || title.trim();
          const key = sections.get(normalize(title));
          if (key === undefined) return value;
          return {
            type: "link",
            url: `#section-${key}`,
            children: [{ type: "text", value }],
            data: { hProperties: { "data-jump": key } },
          };
        },
      ],
      { ignore: ["link", "linkReference"] },
    );
  };
}
