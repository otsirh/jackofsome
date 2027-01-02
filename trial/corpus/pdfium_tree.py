# What PDFium (Chrome, Edge) finds of the structure for screen readers on a page of one file and on a page of another:
# python3 pdfium_tree.py <file> <password> <page> <file> <page>
import ctypes, json, sys
import pypdfium2 as pdfium
raw = pdfium.raw
file, password, page, other, other_page = sys.argv[1:6]
WORDS = {'Alt': raw.FPDF_StructElement_GetAltText, 'ActualText': raw.FPDF_StructElement_GetActualText, 'Lang': raw.FPDF_StructElement_GetLang, 'T': raw.FPDF_StructElement_GetTitle}
if hasattr(raw, 'FPDF_StructElement_GetExpansion'): WORDS['E'] = raw.FPDF_StructElement_GetExpansion
def text(ask, element):
    size = ask(element, None, 0)
    if size <= 2: return ''
    buffer = ctypes.create_string_buffer(size); ask(element, buffer, size)
    return buffer.raw[:size - 2].decode('utf-16-le', 'replace')
def look(path, password, number):
    doc = pdfium.PdfDocument(path, password=password or None)
    page = doc[int(number) - 1]; tree = raw.FPDF_StructTree_GetForPage(page.raw)
    if not tree: return None
    bare, words, seen = [], [], 0
    # Each entry: an element, or the sign that one has ended. No recursion, for some are very deep.
    todo = [raw.FPDF_StructTree_GetChildAtIndex(tree, i) for i in range(raw.FPDF_StructTree_CountChildren(tree) - 1, -1, -1)]
    while todo and seen < 200000:
        element = todo.pop()
        if element == ']': bare.append(']'); continue
        if isinstance(element, int): bare.append(str(element)); continue
        if not element: continue
        seen += 1; bare.append(text(raw.FPDF_StructElement_GetType, element) + '['); todo.append(']')
        said = {key: text(ask, element) for key, ask in WORDS.items()}; words.append({key: value for key, value in said.items() if value})
        for i in range(raw.FPDF_StructElement_CountChildren(element) - 1, -1, -1):
            child = raw.FPDF_StructElement_GetChildAtIndex(element, i)
            number = -1 if child else raw.FPDF_StructElement_GetChildMarkedContentID(element, i)
            # -1: something that is on another page, or a note. Of pages that were left out there is none in the new file.
            if child or number >= 0: todo.append(child if child else number)
    return ' '.join(bare), words
said = {}
try: a = look(file, password, page)
except Exception as error: a = None; said['before'] = str(error)[:80]
try: b = look(other, '', other_page)
except Exception as error: b = None; said['after'] = str(error)[:80]
if not said:
    said['has'] = [a is not None and a[0] != '', b is not None and b[0] != '']
    if said['has'][0] != said['has'][1]: said['only'] = ((a or b)[0] or (b or a)[0])[:300] if (a or b) else ''
    if a and b and (a[0] or b[0]):
        said['elements'] = [len(a[1]), len(b[1])]
        said['same'] = a[0] == b[0]
        if not said['same']:
            at = next((i for i, (x, y) in enumerate(zip(a[0], b[0])) if x != y), min(len(a[0]), len(b[0])))
            said['where'] = [a[0][max(0, at - 60):at + 90], b[0][max(0, at - 60):at + 90]]
        else:
            less = [(x, y) for x, y in zip(a[1], b[1]) if x != y]
            said['words'] = len(less); said['more'] = sum(1 for x, y in less if any(x.get(key) != value for key, value in y.items()))
            said['example'] = [json.dumps(part, ensure_ascii=False)[:160] for part in (less[0] if less else [])]
            worse = next((pair for pair in less if any(pair[0].get(key) != value for key, value in pair[1].items())), None)
            if worse: said['odd'] = [json.dumps(part, ensure_ascii=False)[:200] for part in worse]
print(json.dumps(said))
