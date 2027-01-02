import type { Texts } from './en.ts';

const texts: Texts = {
  copy: 'コピー',
  copied: 'コピーしました',
  copyFailed: '失敗しました',
  openFile: 'ファイルを開く',
  opening: '開いています…',
  clear: '消去',
  earlier: '前のテキストは消えていません。',
  bringBack: '元に戻す',
  show: '表示',
  close: '閉じる',
  notText: 'テキストファイルではありません。',
  notOpened: 'このブラウザではファイルを開けませんでした。ページを再読み込みして、もう一度お試しください。それでも開けない場合は、ブラウザを更新するか、別のブラウザをお使いください。',
  saveFirst: '作業中のものがあれば、再読み込みする前に保存してください。',
  outdated: 'ファイルに最後の変更が入っていません。もう一度ダウンロードしてください。',
  onlyTaken: (names: string, count: number) => `ここで一度に開けるファイルは${count > 1 ? '2つ' : '1つ'}だけです。${names}以外は取り込まれませんでした。`,
  others: (count: number) => `ほか${count}件`,
  fileFailures: {
    folder: 'これはフォルダです。開いて、必要なファイルをドロップしてください。',
    noRoom: 'このファイルはこのブラウザには大きすぎます。別のブラウザか、もっと小さいファイルでお試しください。',
    nothing: 'このフォルダには、ここで開けるファイルがありません。',
    tooMany: 'このフォルダとその中のフォルダには、ファイルが多すぎます。もっと小さいフォルダか、必要なファイルだけをドロップしてください。',
    unreadable: 'ファイルを読み取れませんでした。選んだあとに移動、削除、または変更された可能性があります。もう一度選んでください。',
  },
  late: () => 'ファイルがまだ届いていません。クラウドや別のパソコンから転送中かもしれません。届き次第、自動的に続けます。',
  fileList: {
    download: 'ダウンロード',
    downloadAll: 'すべてダウンロード',
    share: '共有',
    packing: '準備中…',
    packingFailed: 'ファイルをまとめられませんでした。1つずつダウンロードしてください。',
    remove: '削除',
    waiting: '待機中…',
    before: 'これは前の設定で作成したものです。',
  },
  characters: {
    tab: 'タブ',
    noBreak: (code: string) => `改行しない空白（${code}）`,
    space: (code: string) => `特殊な空白（${code}）`,
    unseen: (code: string) => `見えない文字（${code}）`,
    other: (code: string) => `特殊な文字（${code}）`,
    wide: '全角',
    narrow: '半角',
  },
};

export default texts;
