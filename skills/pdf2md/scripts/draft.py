"""Черновик markdown через pymupdf4llm. Это опора для вычитки, не результат.

usage: draft.py <file.pdf> <out.md> [первая-последняя]
"""
import sys, pathlib, pymupdf4llm

src, out = sys.argv[1], sys.argv[2]
kw = {}
if len(sys.argv) > 3:
    a, b = sys.argv[3].split("-")
    kw["pages"] = list(range(int(a) - 1, int(b)))
md = pymupdf4llm.to_markdown(src, **kw)
pathlib.Path(out).write_text(md, encoding="utf-8")
print(f"{out}: {len(md)} символов")
print("ВНИМАНИЕ: формулы этот проход выбрасывает молча, схемы теряет. Вычитывай глазами.")
