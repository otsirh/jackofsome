import type { Texts } from './en.ts';

const texts: Texts = {
  left: '旧版本',
  right: '新版本',
  placeholder: '在此粘贴文本或拖入文件',
  swap: '交换',
  ignoreCase: '忽略大小写',
  ignoreSpaces: '忽略空格',
  split: '并排',
  unified: '单栏',
  empty: '在两侧都放入文本即可查看差异。',
  identical: '两段文本完全相同。',
  equivalent: '没有可显示的差异。两段文本仅在换行符或你选择忽略的内容上有所不同。',
  none: '没有可显示的差异。',
  inPieces: (letter: string, lines: string) => `有些字母（例如“${letter}”）在一个版本中是一个字符，在另一个版本中是多个字符（新版本中的行：${lines}）。读起来没有区别，但程序可以区分它们。`,
  besides: '除此之外，两段文本仅在换行符或你选择忽略的内容上有所不同。',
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
