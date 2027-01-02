import type { Texts } from './en.ts';

const texts: Texts = {
  copy: '拷贝',
  copied: '已拷贝',
  copyFailed: '未拷贝',
  undone: '已撤销。',
  redone: '已重做。',
  openFile: '打开文件',
  opening: '正在打开…',
  clear: '清除',
  earlier: '之前的文本没有丢失。',
  bringBack: '恢复',
  onlyPart: (file: string) => `这段文本太大，无法在这里编辑${file && `（${file}）`}。文本框只显示其中一部分，但本页的其他功能都使用全文。`,
  show: '查看',
  close: '关闭',
  notText: '这不是文本文件。',
  notOpened: '此浏览器未能打开这个文件。请重新加载页面后再试。如果还是不行，请更新浏览器或换一个浏览器。',
  saveFirst: '如果你正在处理文件，请在重新加载前保存。',
  outdated: '文件中没有你最近的修改。请重新下载。',
  onlyTaken: (names: string, count: number) => `这里一次只能打开${count > 1 ? '两' : '一'}个文件。除 ${names} 外，其余文件均已略过。`,
  others: (count: number) => `另外 ${count} 个文件`,
  fileFailures: {
    folder: '这是一个文件夹。请打开它，把需要的文件拖进来。',
    noRoom: '这个文件对此浏览器来说太大了。请换一个浏览器，或试试小一些的文件。',
    nothing: '这个文件夹里没有可以在这里打开的文件。',
    tooMany: '这个文件夹及其子文件夹中的文件太多。请拖入小一些的文件夹，或只拖入需要的文件。',
    unreadable: '无法读取文件。它可能在选择之后被移动、删除或更改了。请重新选择。',
  },
  late: (count: number) => (count > 1
    ? '这些文件尚未传到。它们可能还在从云端或另一台电脑传输。传到后会自动继续处理。'
    : '文件尚未传到。它可能还在从云端或另一台电脑传输。传到后会自动继续处理。'),
  fileList: {
    download: '下载',
    downloadAll: '全部下载',
    share: '共享',
    packing: '正在准备…',
    packingFailed: '无法把文件打包在一起。请逐个下载。',
    remove: '移除',
    waiting: '等待中…',
    before: '这是用之前的设置生成的。',
    now: '现在',
    becomes: (before, after) => `${before}，现在 ${after}`,
  },
  characters: {
    tab: '制表符',
    noBreak: (code: string) => `不间断空格（${code}）`,
    space: (code: string) => `特殊空格（${code}）`,
    unseen: (code: string) => `不可见字符（${code}）`,
    other: (code: string) => `特殊字符（${code}）`,
    wide: '全角',
    narrow: '半角',
  },
};

export default texts;
