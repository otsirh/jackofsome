# Sorts what names.mts found, next to what the lists of Adobe and of TeX say: python3 names.py <found.jsonl> <folder with the lists> <names of these lists that pdf.js lacks>
import collections, json, re, sys
found, folder, lacking = sys.argv[1:4]; lists = {}
def put(name, text, who): lists.setdefault(name, {})[who] = text
hexes = lambda s: ''.join(chr(int(x, 16)) for x in re.split(r'[ ,]+', s.strip()) if x)
for who, file in (('adobe', 'glyphlist.txt'), ('tex', 'texglyphlist.txt')):
    try:
        for line in open(f'{folder}/{file}', errors='replace'):
            if ';' in line and not line.startswith('#'): name, code = line.strip().split(';')[:2]; put(name, code, who)
    except OSError as error: print('no', file, error)
try:
    for name, code in re.findall(r'\\pdfglyphtounicode\{([^}]+)\}\{([^}]+)\}', open(f'{folder}/glyphtounicode.tex', errors='replace').read()): put(name, code, 'pdftex')
except OSError as error: print('no glyphtounicode', error)
by = collections.defaultdict(lambda: [set(), collections.Counter(), set()])
for line in open(found):
    name, code, kind, table, file = json.loads(line); by[name][0].add(file); by[name][1][kind + (' with a table' if table else '')] += 1; by[name][2].add(code)
def shown(name): return ' '.join(f'{who}={code}' for who, code in lists.get(name, {}).items())
numbered = re.compile(r'\d'); words = {n: v for n, v in by.items() if not numbered.search(n) or n in lists}; rest = {n: v for n, v in by.items() if n not in words}
print(f'### names that pdf.js does not know: {len(words)} words, {len(rest)} with numbers')
for name, (files, kinds, codes) in sorted(words.items(), key=lambda x: (-len(x[1][0]), x[0]))[:400]: print(f'NAME {name} | files {len(files)} | {dict(kinds.most_common(3))} | codes {sorted(codes)[:4]} | {shown(name) or "-"} | {sorted(files)[0][-60:]}')
shapes = collections.Counter(re.sub(r'\d+', '0', n) for n in rest); print('### with numbers:', ', '.join(f'{k} x{v}' for k, v in shapes.most_common(60)))
missing = [l.strip() for l in open(lacking) if l.strip()]; print(f'### on the lists and not in pdf.js: {len(missing)}')
line = ''
for name in sorted(missing):
    line += f'{name}={"/".join(sorted(set(lists.get(name, {}).values())))}; '
    if len(line) > 1500: print('LACKS', line); line = ''
print('LACKS', line)
