import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'ここにPDFをドロップ',
  choose: 'PDFを選択',
  local: 'ファイルはブラウザ内にとどまり、アップロードされることはありません。',
  opening: '開いています…',
  failures: {
    word: 'これはWordファイルです。PDFとして保存してから、もう一度追加してください。',
    xfa: 'このフォームはAdobe Readerでのみ開けます。そこからPDFに出力して、新しいファイルを追加してください。',
    'no-pages': 'このPDFにはページが見つかりませんでした。PDFを作り直すか、送信者に新しいファイルを依頼してください。',
    invalid: 'PDFとして開けません。破損しているか、別の種類のファイルの可能性があります。ほかのアプリで開ける場合は、そこからPDFに出力して、新しいファイルを追加してください。',
  },
  limit: 'ファイルサイズの上限',
  unreadable: (example: string) => `サイズを読み取れません。「${example}」のように入力してください。`,
  other: '別のファイル',
  download: 'ダウンロード',
  pages: (count: number) => `${count}ページ`,
  askLimit: 'ファイルサイズの上限を入力してください。',
  already: 'ファイルはすでに十分小さいです。',
  working: '処理中…',
  progress: (attempt: number, picture: number, pictures: number) => `${attempt}回目：画像 ${picture}／${pictures}`,
  recoded: (count: number) => `${count}枚の画像を小さくして保存し直しました。`,
  lossless: '何も失われていません。ファイルをより無駄なく保存し直しただけです。',
  short: (limit: string) => `${limit}までは小さくできません。これが最小です。`,
  cannot: 'このファイルはこれ以上小さくできません。',
  rest: (size: string) => `ファイルのうち${size}は、テキスト、フォント、図面、そのまま残す種類の画像です。`,
  floor: '画像はこのツールで小さくできる限界まで小さくなっています。これ以上小さくすると、細かい文字が読めなくなります。',
  gaveUp: '一部の画像を保存し直せませんでした。ブラウザのメモリが足りない可能性があります。別のブラウザかパソコンでお試しください。',
  broken: (count: number) => `ファイル内の画像${count}枚は、一部が欠けているか破損しているため、そのまま残しました。`,
  failed: 'ファイルを小さくできませんでした。ほかのアプリで開ける場合は、そこからPDFに出力して新しいファイルを追加するか、別のブラウザをお使いください。',
  digitallySigned: 'このファイルにはデジタル署名があります。署名は新しいファイルにも表示されますが、無効になります。',
  unlocked: 'ダウンロードするファイルにはパスワードがかかりません。送る相手にご注意ください。',
  kept: '文字は文字のまま残り、これまでどおり検索やコピーができます。保存し直すのはファイル内の画像だけで、ピクセル数を減らし、少し粗くします。',
};

export default texts;
