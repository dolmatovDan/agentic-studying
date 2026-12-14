"""Разведка PDF: что внутри и чем это конвертировать.

usage: probe.py <file.pdf>
"""
import sys, pymupdf

def main(path):
    d = pymupdf.open(path)
    n = len(d)
    print(f"файл:      {path}")
    print(f"страниц:   {n}")
    print(f"producer:  {d.metadata.get('producer') or '—'}")
    box = d[0].rect
    kind = "слайды (альбом)" if box.width > box.height else "документ (портрет)"
    print(f"формат:    {box.width:.0f}x{box.height:.0f} pt, {kind}")

    text = sum(len(p.get_text().strip()) for p in d)
    print(f"текст:     {text} символов, {text // max(n, 1)} на страницу"
          + ("  ← текстового слоя нет, нужен OCR" if text < 50 * n else ""))

    # растровые: get_images() отдаёт общий ресурс LibreOffice на каждой странице,
    # поэтому «где реально нарисована» проверяется через get_image_rects
    xrefs = {x[0] for p in d for x in p.get_images(full=True)}
    print(f"растровых: {len(xrefs)} уникальных")
    for xr in sorted(xrefs):
        px = d.extract_image(xr)
        placed = [i for i, p in enumerate(d, 1) if p.get_image_rects(xr)]
        tag = "  ← фон шаблона" if len(placed) > n * 0.8 else ""
        print(f"           xref {xr}: {px['width']}x{px['height']} {px['ext']},"
              f" {len(px['image']) // 1024} KB, страницы {placed}{tag}")

    # векторная графика: её get_images не видит, вырезается только рендером
    print("вектор:    страницы со схемами (объектов > 5):")
    for i, p in enumerate(d, 1):
        k = len(p.get_drawings())
        if k > 5:
            print(f"           стр.{i}: {k} объектов, текста {len(p.get_text())} симв.")

if __name__ == "__main__":
    main(sys.argv[1])
