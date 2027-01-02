import { writeFileSync } from 'node:fs';
const pairs = [
  [/[ \t\u200b]+$/, /(?<![ \t\u200b])[ \t\u200b]+$/, [' ', '\t', '\u200b', 'a', '\n']],
  [/[ \t\u200b\u3000]+$/, /(?<![ \t\u200b\u3000])[ \t\u200b\u3000]+$/, [' ', '\u3000', '\u200b', 'a', '\n']],
  [/[^\S\n]+$/gm, /(?<![^\S\n])[^\S\n]+$/gm, [' ', '\t', 'a', '\n', '\u00a0', '\u2028', '\r']],
  [/\n+$/, /(?<!\n)\n+$/, ['\n', 'a', ' ']],
  [/(?<=(?<![\p{L}\p{N}])[«‹]) +| +(?=[»›](?![\p{L}\p{N}]))/gu, /(?<=(?<![\p{L}\p{N}])[«‹]) +|(?<! ) +(?=[»›](?![\p{L}\p{N}]))/gu, [' ', ' ', '«', '»', 'a']],
  [/(?<=[\p{Ps}¿¡“‘]) +| +(?=[\p{Pe}!?,.”])/gu, /(?<=[\p{Ps}¿¡“‘]) +|(?<! ) +(?=[\p{Pe}!?,.”])/gu, [' ', ' ', '(', ')', '“', '”', 'a', '.']],
  [/(\d+)\s+(\d+)\s+R/g, /(?<!\d)(\d+)\s+(\d+)\s+R/g, ['1', '0', ' ', '\n', 'R', 'x']],
  [/\d+\s+\d+\s*obj|endobj/g, /(?<!\d)\d+\s+\d+\s*obj|endobj/g, ['1', '0', ' ', 'obj', 'endobj', 'x']],
  [/^(?:\ufffd[\ufffd\p{M}]*\s+)+|(?:\s+\ufffd[\ufffd\p{M}]*)+$/gu, /^(?:\ufffd[\ufffd\p{M}]*\s+)+|(?=\s)(?<!\s|\s\ufffd[\ufffd\p{M}]*)(?:\s+\ufffd[\ufffd\p{M}]*)+$/gu, [' ', '\n', '\ufffd', '\u0301', 'a']],
  [/(?:<.+\n){1,100}/g, /(?:^<.+\n){1,100}/gm, ['<1> <2>\n', '<12> [<3>]\n', '<4>\n']],
  ...[String.raw`\p{Cs}`, String.raw`\p{Cs}(?<![\u{10000}-\u{10ffff}])`].flatMap((HALF) => {
    const NOTHING = String.raw`\0-\x08\n-\x1f\x7f-\x9f\u2028\u2029\ufff9-\ufffc\p{DI}\p{NChar}`;
    const UNSEEN = HALF.length > 8 ? `(?:[${NOTHING}]|${HALF})` : String.raw`[${NOTHING}\p{Cs}]`;
    const EDGE = String.raw`(?:[^\p{L}\p{M}\p{N}\p{Cs}\ufffd]|${HALF})`;
    const START = String.raw`^(?:[^\p{L}\p{N}\ufffd]|\u0640)+|`;
    const many = ['a', '\u200d', '\u00ad', '\u0301', '😀', '😀'[0], '😀'[1], '𠮷', '.', ' ', '\u0640', '\ufffd', '7'];
    return [
      [new RegExp(`${UNSEEN}+$`, 'u'), new RegExp(`(?<!${UNSEEN})${UNSEEN}+$`, 'u'), many],
      [new RegExp(`${UNSEEN}+$`, 'u'), new RegExp(`^[^]*(?!${UNSEEN})[^]`, 'u'), many],
      [new RegExp(`${START}${EDGE}+$`, 'gu'), new RegExp(`${START}(?<!${EDGE})${EDGE}+$`, 'gu'), many],
    ];
  }),
  [/(?:[\p{L}\p{M}\p{N}\ufffd]+-[^\S\n]*\n[\s-]*)+$/u, /(?<![\p{L}\p{M}\p{N}\ufffd])(?:[\p{L}\p{M}\p{N}\ufffd]+-[^\S\n]*\n[\s-]*)+$/u, ['a', 'б', '7', '-', '-\n', '\n', ' ', '\u0301', '\ufffd', '𠮷', '.']],
  [/^(?:\()?x$/, /^(?:\()?x$/, ['x']],
];

const told = (pattern) => [pattern.source, pattern.flags];
writeFileSync(process.argv[2], JSON.stringify(pairs.map(([before, now, letters]) => [told(before), told(now), letters])));
console.log(pairs.length);
