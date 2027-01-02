import type { Texts } from './en.ts';

const texts: Texts = {
  left: '旧版本',
  right: '新版本',
  placeholder: '在此粘贴文本或拖入文件',
  swap: '交换',
  swapped: '已交换。',
  ignoreCase: '忽略大小写',
  ignoreSpaces: '忽略空格',
  split: '并排',
  unified: '单栏',
  empty: '在两侧都放入文本即可查看差异。',
  identical: '两段文本完全相同。',
  filesDiffer: '两段文本完全相同，但文件不同。',
  equivalent: '没有可显示的差异。两段文本仅在换行符或你选择忽略的内容上有所不同。',
  none: '没有可显示的差异。',
  inPieces: (letter: string, lines: string) => `有些字母（例如“${letter}”）在两个版本中的存储方式不同（新版本中的行：${lines}）。读起来没有区别，但程序可以区分它们。`,
  besides: '除此之外，两段文本仅在换行符或你选择忽略的内容上有所不同。',
  lineEnds: (lines: string) => `换行符也不同（新版本中的行：${lines}）。`,
  mark: (isNew: boolean) => `只有${isNew ? '新' : '旧'}版本以字节顺序标记（BOM）开头。它告诉程序如何读取文件，在文本中看不到。有些程序需要它，有些程序则会因它而出错。`,
  encodings: (older: string, newer: string) => `两个文件的编码不同：旧版本按 ${older} 读取，新版本按 ${newer} 读取。如果程序把一种编码当成另一种，就会显示错误的文字。`,
  tooDifferent: '文本太大且差异过多，无法在此比较。请试试其中较小的一部分。',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && `更改 ${changed} 行`,
      added && `新增 ${added} 行`,
      removed && `删除 ${removed} 行`,
    ].filter(Boolean).join('，'),
  folded: (count: number) => `显示另外 ${count} 行未更改的内容`,
  more: (count: number) => `再显示 ${count} 行`,
  unchanged: (count: number) => `${count} 行未更改`,
  missing: (count: number) => `另有 ${count} 行未打印`,
  kinds: { changed: '已更改', added: '已新增', removed: '已删除' },
};

export default texts;
