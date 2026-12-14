"""Вырезает область страницы в PNG. Единственный способ достать векторную схему.

usage: crop.py <file.pdf> <страница> <out.png> [x0,y0,x1,y1 в долях страницы] [dpi]
       без bbox режет всю страницу; доли считаются от левого верхнего угла
"""
import sys, pymupdf

src, page, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
frac = sys.argv[4] if len(sys.argv) > 4 else None
dpi = int(sys.argv[5]) if len(sys.argv) > 5 else 110

p = pymupdf.open(src)[page - 1]
clip = None
if frac:
    x0, y0, x1, y1 = (float(v) for v in frac.split(","))
    r = p.rect
    clip = pymupdf.Rect(r.x0 + x0 * r.width, r.y0 + y0 * r.height,
                        r.x0 + x1 * r.width, r.y0 + y1 * r.height)
pix = p.get_pixmap(dpi=dpi, clip=clip)
pix.save(out)
print(f"{out}: {pix.width}x{pix.height}px, {len(pix.tobytes('png')) // 1024} KB")
