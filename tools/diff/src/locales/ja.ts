import type { Texts } from './en.ts';

const texts: Texts = {
  left: '旧バージョン',
  right: '新バージョン',
  placeholder: 'テキストを貼り付けるか、ファイルをドロップ',
  swap: '入れ替え',
  swapped: '入れ替えました。',
  ignoreCase: '大文字と小文字を区別しない',
  ignoreSpaces: '空白を無視',
  split: '左右に並べる',
  unified: '1列表示',
  empty: '両側にテキストを入れると、違いが表示されます。',
  identical: '2つのテキストは完全に同じです。',
  filesDiffer: '2つのテキストは完全に同じですが、ファイルは同じではありません。',
  equivalent: '表示する違いはありません。異なるのは改行コードか、無視するように選んだ部分だけです。',
  none: '表示する違いはありません。',
  inPieces: (letter: string, lines: string) => `「${letter}」のように、2つのバージョンで保存のされ方が異なる文字があります（新バージョンの行：${lines}）。読む人には同じですが、プログラムは区別することがあります。`,
  besides: 'そのほかに異なるのは、改行コードか、無視するように選んだ部分だけです。',
  lineEnds: (lines: string) => `改行コードも異なります（新バージョンの行：${lines}）。`,
  mark: (isNew: boolean) => `${isNew ? '新' : '旧'}バージョンだけがバイトオーダーマーク（BOM）で始まっています。ファイルの読み方をプログラムに伝えるもので、テキストには表示されません。必要とするプログラムもあれば、これが原因でエラーになるプログラムもあります。`,
  encodings: (older: string, newer: string) => `ファイルの文字コードが異なります。旧バージョンは${older}、新バージョンは${newer}として読み込みました。文字コードを取り違えるプログラムでは文字化けします。`,
  tooDifferent: 'テキストが大きく、違いも多すぎるため、ここでは比較できません。一部分に絞ってお試しください。',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && `${changed}行を変更`,
      added && `${added}行を追加`,
      removed && `${removed}行を削除`,
    ].filter(Boolean).join('、'),
  folded: (count: number) => `変更のない残り${count}行を表示`,
  more: (count: number) => `さらに${count}行を表示`,
  unchanged: (count: number) => `変更のない${count}行`,
  missing: (count: number) => `ほか${count}行は印刷されていません`,
  kinds: { changed: '変更', added: '追加', removed: '削除' },
};

export default texts;
