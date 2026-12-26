import type { Texts } from './en.ts';

const texts: Texts = {
  left: '旧バージョン',
  right: '新バージョン',
  placeholder: 'テキストを貼り付けるか、ファイルをドロップ',
  swap: '入れ替え',
  ignoreCase: '大文字と小文字を区別しない',
  ignoreSpaces: '空白を無視',
  split: '左右に並べる',
  unified: '1列表示',
  empty: '両側にテキストを入れると、違いが表示されます。',
  identical: '2つのテキストは完全に同じです。',
  equivalent: '表示する違いはありません。異なるのは改行コードか、無視するように選んだ部分だけです。',
  none: '表示する違いはありません。',
  inPieces: (letter: string, lines: string) => `「${letter}」のように、一方のバージョンでは1文字、もう一方では複数の文字で書かれている文字があります（新バージョンの行：${lines}）。読む人には同じですが、プログラムは区別することがあります。`,
  besides: 'そのほかに異なるのは、改行コードか、無視するように選んだ部分だけです。',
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
