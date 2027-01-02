# What PDFium (Chrome, Edge) draws and reads on a page of one file and on a page of another: python3 pdfium_pair.py <file> <password> <page> <file> <page> <1 to draw>
import json, sys
import pypdfium2 as pdfium
file, password, page, other, other_page, draws = sys.argv[1:7]
def look(path, password, number):
    doc = pdfium.PdfDocument(path, password=password or None)
    if doc.get_formtype() != 0: doc.init_forms()
    page = doc[int(number) - 1]; text = page.get_textpage().get_text_range(); dots = None
    if draws == '1':
        bitmap = page.render(scale=60 / 72, rev_byteorder=True, force_bitmap_format=pdfium.raw.FPDFBitmap_BGRx); dots = (bitmap.width, bitmap.height, bitmap.stride, bytes(bitmap.buffer))
    return text, dots
said = {}
try: a, da = look(file, password, page)
except Exception as error: a, da = None, None; said['before'] = str(error)[:80]
try: b, db = look(other, '', other_page)
except Exception as error: b, db = None, None; said['after'] = str(error)[:80]
said.update(a=a, b=b)
if draws == '1' and da and db:
    if da[:2] != db[:2]: said['draw'] = f'{da[0]}x{da[1]}, then {db[0]}x{db[1]}'
    else:
        (w, h, sa, pa), (_, _, sb, pb) = da, db; count = 0; lo = [w, h]; hi = [0, 0]
        for y in range(h):
            ra = pa[y * sa:y * sa + 4 * w]; rb = pb[y * sb:y * sb + 4 * w]
            if ra == rb: continue
            for x in range(w):
                i = 4 * x
                if abs(ra[i] - rb[i]) + abs(ra[i + 1] - rb[i + 1]) + abs(ra[i + 2] - rb[i + 2]) > 120: count += 1; lo = [min(lo[0], x), min(lo[1], y)]; hi = [max(hi[0], x), max(hi[1], y)]
        said['draw'] = f'{count} of {w}x{h} at {lo[0]},{lo[1]}-{hi[0]},{hi[1]}' if count > 12 else ''
print(json.dumps(said))
