import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: '⌘VまたはCtrl+Vでスクリーンショットを貼り付けるか、ここに画像をドロップ',
  choose: '画像を選択',
  paste: '貼り付け',
  local: '画像はブラウザ内にとどまり、アップロードされることはありません。',
  openFailed: 'このブラウザではその画像を開けません。PNGまたはJPGをお試しください。',
  nothingToPaste: 'コピーされた画像がないか、ブラウザがアクセスを許可していません。⌘VまたはCtrl+Vをお試しください。',
  tools: {
    select: '選択', arrow: '矢印', box: '四角形', ellipse: '円', marker: 'ハイライト',
    pen: 'ペン', text: 'テキスト', step: '番号', hide: '隠す', crop: '切り抜き',
  },
  hints: {
    select: '移動や変更をしたいものをクリックします。',
    arrow: '指し示したい場所に向かってドラッグします。',
    box: '画像の一部を囲むようにドラッグします。',
    ellipse: '画像の一部を囲むようにドラッグします。',
    marker: '目立たせたい部分をドラッグします。',
    pen: '自由に描けます。',
    text: '文字を書きたい場所をクリックします。',
    step: 'クリックして次の番号を配置します。',
    hide: '見せたくない部分をドラッグします。完全に塗りつぶされ、完成した画像から元に戻すことはできません。',
    crop: '残したい部分を囲むようにドラッグします。',
  },
  colors: { red: '赤', yellow: '黄', green: '緑', blue: '青', black: '黒', white: '白' },
  sizes: ['細い', '中', '太い'],
  undo: '取り消す',
  redo: 'やり直す',
  remove: '削除',
  uncrop: '画像全体に戻す',
  other: '別の画像',
  copy: 'コピー',
  copied: 'コピーしました',
  copyFailed: 'ブラウザがコピーを許可しませんでした。代わりに画像をダウンロードしてください。',
  download: 'ダウンロード',
  downloadFailed: '画像を保存できませんでした。変更内容は残っています。より小さい範囲に切り抜いてお試しください。',
  unsaved: 'コピーもダウンロードもしていない変更があります。破棄しますか？',
  canvas: '注釈付きの画像',
};

export default texts;
