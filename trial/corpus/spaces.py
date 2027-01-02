# Says what is read otherwise: spaces.py <folder with before.json and after.json>
import sys, json, difflib
from collections import Counter
D = sys.argv[1]
read = lambda name: {(f, n): x for f, n, x in map(json.loads, open(f'{D}/{name}.json'))}
a, b = read('before'), read('after')
files = {}
for key in sorted(a.keys() & b.keys()):
    x, y = a[key], b[key]
    if x == y: continue
    lines = list(zip(x.split('\n'), y.split('\n'))) if x.count('\n') == y.count('\n') else [(x, y)]
    for one, other in lines:
        if one == other: continue
        for op, i, j, k, l in difflib.SequenceMatcher(None, one[:20000], other[:20000], autojunk=False).get_opcodes():
            if op == 'equal': continue
            kinds = files.setdefault(key[0], {})
            kind = (ascii(one[i:j])[:24], ascii(other[k:l])[:24])
            kinds.setdefault(kind, [0, key[1], ascii(one[max(0, i - 24):j + 24])[:110], ascii(other[max(0, k - 24):l + 24])[:110]])[0] += 1
print('FILES', len(files), 'of', len({f for f, _ in a}))
for file, kinds in sorted(files.items()):
    print('FILE', '/'.join(file.split('/')[-3:]))
    for (one, other), (count, page, x, y) in sorted(kinds.items(), key=lambda item: -item[1][0])[:6]:
        print(f'   {count} x {one} -> {other}  p. {page}: {x}  =>  {y}')
