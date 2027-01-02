# What PDFium (Chrome, Edge) reads on a page, or draws as a PPM: python3 pdfium_page.py read|draw <file> <page> <dpi> <out.ppm>
import sys
import pypdfium2 as pdfium
what, file, number, dpi, out = (sys.argv[1:] + ['100', '-'])[:5]
doc = pdfium.PdfDocument(file)
if doc.get_formtype() != 0: doc.init_forms()
page = doc[int(number) - 1]
if what == 'read':
    sys.stdout.reconfigure(encoding='utf-8', errors='backslashreplace'); print(page.get_textpage().get_text_range())
else:
    b = page.render(scale=int(dpi) / 72, rev_byteorder=True, force_bitmap_format=pdfium.raw.FPDFBitmap_BGRx); data = bytes(b.buffer); rows = bytearray()
    for y in range(b.height):
        row = data[y * b.stride:y * b.stride + 4 * b.width]; part = bytearray(3 * b.width); part[0::3] = row[0::4]; part[1::3] = row[1::4]; part[2::3] = row[2::4]; rows += part
    open(out, 'wb').write(b'P6\n%d %d\n255\n' % (b.width, b.height) + rows)
