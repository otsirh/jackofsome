import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: '将 PDF 文件和照片拖到这里',
  choose: '选择文件',
  local: '文件只留在你的浏览器中，绝不会上传。',
  opening: '正在打开…',
  failures: {
    word: '这是 Word 文件。请存为 PDF 后重新添加。',
    xfa: '此表单只能用 Adobe Reader 打开。请在其中打印为 PDF，再添加新文件。',
    invalid: '无法作为 PDF 打开。文件可能已损坏，或者是其他类型的文件。',
    image: '此浏览器无法打开该图片。请试试 JPG 或 PNG。',
  },
  add: '添加文件',
  selectAll: '全选',
  selectNone: '取消选择',
  selected: (count: number) => `已选择：${count}`,
  rotate: '旋转',
  remove: '删除',
  keep: '仅保留所选',
  undo: '撤销',
  redo: '重做',
  download: '下载 PDF',
  saving: '正在存储…',
  hint: '拖动页面即可调整顺序。在手机上请先长按，再拖动。',
  empty: '没有页面了。',
  page: (number: number) => `第 ${number} 页`,
  from: (name: string, page: number) => `${name}，第 ${page} 页`,
  earlier: '前移',
  later: '后移',
  dragging: (count: number) => `${count} 页`,
  digitallySigned: '其中一个文件带有数字签名。签名在新文件中仍可见，但不再有效。',
  unlocked: '下载的文件将不带密码。发送给他人时请注意。',
  saveFailed: '无法存储文件。你的页面仍然保留。',
  sourceFailed: (name: string) => `${name} 已损坏，无法包含在内。请移除其页面后重试。`,
  unsaved: '你的页面尚未下载。要放弃吗？',
};

export default texts;
