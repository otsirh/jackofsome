import type { Texts } from './en.ts';

const move = '矢印キーで移動します。Shiftキーを押しながらだと大きく動きます。';
const leave = 'Deleteキーで削除し、Escキーでツールに戻ります。';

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
  twoFingers: '2本の指で画像を動かせます。',

  opposite: {
    click: '次に、反対側の角をクリックします。Escキーでキャンセルします。',
    tap: '次に、反対側の角をタップします。',
  },
  target: {
    click: '次に、矢印で指す場所をクリックします。Escキーでキャンセルします。',
    tap: '次に、矢印で指す場所をタップします。',
  },

  keys: {
    put: 'マウスを使わない場合は、Enterキーを押すと中央に表示されます。',
    crop: 'マウスを使わない場合は、Enterキーを押すと中央に枠が表示されます。',
    select: 'マウスを使わない場合は、Tabキーで選択します。',
    pen: '描くにはマウス、指、またはペンが必要です。',
    typing: '入力が終わったらEscキーを押します。',
    arrow: `${move}Tabキーで両端に移ります。${leave}`,
    area: `${move}Tabキーで四隅に移ります。${leave}`,
    text: `Enterキーでテキストを開きます。${move}${leave}`,
    other: `${move}${leave}`,
    frame: `${move}Tabキーで四隅に移ります。Enterキーで画像を切り抜き、Escキーで元のままにします。`,
    handle: move,
  },
  names: { marker: 'ハイライト部分', pen: 'ペンの線', step: (n: number) => `番号 ${n}`, hide: '隠した部分', frame: '残す部分' },
  ends: ['始点', '先端'],
  corners: ['左上の角', '右上の角', '右下の角', '左下の角'],
  removed: '削除しました。',
  cropped: '画像を切り抜きました。',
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
  tooLarge: 'この画像はこのブラウザには大きすぎます。変更内容は残っています。より小さい範囲に切り抜いてお試しください。',
  capped: 'このブラウザではこの大きさの画像を扱えないため、縮小しました。',
  tooLong: '文字が多すぎて画像に収まらず、最後の部分が欠けます。短くしてください。',
  unsaved: 'コピーもダウンロードもしていない変更があります。破棄しますか？',
  canvas: '注釈付きの画像',
};

export default texts;
