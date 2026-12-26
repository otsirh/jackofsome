import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: '画像をここにドロップ',
  choose: '画像を選択',
  local: '画像はブラウザ内にとどまり、アップロードされることはありません。',
  format: '形式',
  maxBytes: 'ファイルサイズの上限',
  maxSide: '長辺の上限',
  pixels: 'px',
  unreadable: (example: string) => `サイズを読み取れません。「${example}」のように入力してください。`,
  add: '画像を追加',
  download: 'ダウンロード',
  downloadAll: 'すべてダウンロード',
  packing: '準備中…',
  remove: '削除',
  waiting: '待機中…',
  working: '処理中…',
  failures: {
    open: 'このブラウザではこの画像を開けません。',
    tooLarge: 'この画像はこのブラウザには大きすぎます。長辺の上限を小さくしてください。',
    packing: 'ファイルをまとめられませんでした。1つずつダウンロードしてください。',
  },
  before: 'これは前の設定で作成したものです。',
  capped: 'このブラウザではこの大きさの画像を扱えないため、小さくして保存しました。',
  still: 'アニメーションは静止画になります。',
  clean: '新しいファイルには、撮影場所などカメラの情報は一切含まれません。',
};

export default texts;
