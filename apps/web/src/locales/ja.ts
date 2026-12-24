import type { Texts } from './en.ts';

const texts: Texts = {
  headline: 'ファイルをドロップするだけ',
  lead: 'インストール、アカウント登録、支払いはすべて不要です。ファイルはブラウザ内で処理され、アップロードされることはありません。',
  drop: 'ここにファイルをドロップ',
  choose: 'ファイルを選択',
  word: 'Wordファイルはまだここで開けません。Word、Pages、またはGoogle Docsで開き、PDFとして保存してから、もう一度ドロップしてください。',
  unsupported: 'この種類のファイルに対応したツールはまだありません。',
  unsupportedTogether: 'これらのファイルをまとめて開けるツールはありません。1つずつお試しください。',
  which: (name: string, count: number) => (count > 1 ? `この${count}件のファイルをどうしますか？` : `${name}をどうしますか？`),
  tools: 'ツール',
  loading: '読み込み中…',
  crashed: '問題が発生しました。ページを再読み込みして、もう一度お試しください。',
  notFound: 'ページが見つかりません。',
  home: 'ホームに戻る',
  language: '言語',
};

export default texts;
