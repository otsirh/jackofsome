import type { Texts } from './en.ts';

const texts: Texts = {
  headline: 'ファイルをドロップするだけ',
  lead: 'インストール、アカウント登録、支払いはすべて不要です。ファイルはブラウザ内で処理され、アップロードされることはありません。',
  drop: 'ここにファイルをドロップ',
  choose: 'ファイルを選択',
  word: 'Wordファイルはまだここで開けません。Word、Pages、またはGoogle Docsで開き、PDFとして保存してから、もう一度ドロップしてください。',
  office: 'この種類のファイルに対応したツールはまだありません。作成したアプリで開き、PDFとして保存してから、もう一度ドロップしてください。',
  image: 'この種類の画像に対応したツールはまだありません。別のアプリで開き、PDF、JPG、またはPNGとして保存してから、もう一度ドロップしてください。',
  unsupported: 'この種類のファイルに対応したツールはまだありません。',
  unsupportedTogether: 'これらのファイルをまとめて開けるツールはありません。1つずつお試しください。',
  which: (name: string, count: number) => (count > 1 ? `この${count}件のファイルをどうしますか？` : `${name}をどうしますか？`),
  onlyTaken: (names: string, count: number) => `ここで一度に開けるファイルは${count > 1 ? '2つ' : '1つ'}だけです。${names}以外は取り込まれませんでした。`,
  leftOut: (names: string) => `このツールでは${names}を開けないため、取り込みませんでした。`,
  others: (count: number) => `ほか${count}件`,
  tools: 'ツール',
  loading: '読み込み中…',
  notFound: 'ページが見つかりません。',
  home: 'ホームに戻る',
  notYet: '言語はまだ切り替わっていません。',
  saveFirst: '作業中のものがあれば、再読み込みする前に保存してください。',
  licenses: 'オープンソースライセンス',
};

export default texts;
