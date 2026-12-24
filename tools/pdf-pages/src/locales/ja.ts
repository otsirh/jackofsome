import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'PDFファイルや写真をここにドロップ',
  choose: 'ファイルを選択',
  local: 'ファイルはブラウザ内にとどまり、アップロードされることはありません。',
  opening: '開いています…',
  failures: {
    word: 'これはWordファイルです。PDFとして保存してから、もう一度追加してください。',
    xfa: 'このフォームはAdobe Readerでのみ開けます。そこからPDFに出力して、新しいファイルを追加してください。',
    invalid: 'PDFとして開けません。破損しているか、別の種類のファイルの可能性があります。',
    image: 'このブラウザではその画像を開けません。JPGまたはPNGをお試しください。',
  },
  add: 'ファイルを追加',
  selectAll: 'すべて選択',
  selectNone: '選択を解除',
  selected: (count: number) => `選択中：${count}件`,
  rotate: '回転',
  remove: '削除',
  keep: '選択したページのみ残す',
  undo: '取り消す',
  redo: 'やり直す',
  download: 'PDFをダウンロード',
  saving: '保存中…',
  hint: 'ページをドラッグして並べ替えます。スマートフォンでは長押ししてからドラッグします。',
  empty: 'ページがありません。',
  page: (number: number) => `${number}ページ`,
  from: (name: string, page: number) => `${name}、${page}ページ`,
  earlier: '前へ移動',
  later: '後ろへ移動',
  dragging: (count: number) => `${count}ページ`,
  digitallySigned: 'デジタル署名のあるファイルが含まれています。署名は新しいファイルにも表示されますが、無効になります。',
  unlocked: 'ダウンロードするファイルにはパスワードがかかりません。送る相手にご注意ください。',
  saveFailed: 'ファイルを保存できませんでした。ページは残っています。',
  sourceFailed: (name: string) => `${name}は破損しているため、含めることができません。このファイルのページを削除して、もう一度お試しください。`,
  unsaved: 'ページはまだダウンロードされていません。破棄しますか？',
};

export default texts;
