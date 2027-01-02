import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: '将 PDF 拖到这里',
  choose: '选择 PDF',
  local: '文件只留在你的浏览器中，绝不会上传。',
  why: '在文字上画一个黑块并不能删除它：文字仍留在文件里，照样可以拷贝。在这里，每个加了黑块的页面都会重新绘制成图片，黑块下面什么都不会留下。',
  opening: '正在打开…',
  openErrors: {
    invalid: '无法将此文件作为 PDF 打开。它可能已损坏，或者是其他类型的文件。如果能用其他程序打开，请在其中打印为 PDF，再试试新文件。',
    word: '这是 Word 文件。请在 Word、Pages 或 Google 文档中打开，存为 PDF 后拖到这里。',
    xfa: '这是 XFA 表单，只能用 Adobe Reader 打开。请在其中打印为 PDF，再试试新文件。',
    'no-pages': '此 PDF 中没有找到任何页面。请重新生成一份，或请发送者提供新文件。',
  },

  box: '黑块',
  remove: '删除',
  corners: ['左上角', '右上角', '右下角', '左下角'],
  removed: '已删除。',
  /** What the keyboard does with a box, and with a corner of it. */
  keys: {
    box: '按方向键移动，同时按住 Shift 键可加大步幅。按 Tab 键可移到各个角。按 Delete 键删除，按 Esc 键返回工具。',
    corner: '按方向键移动，同时按住 Shift 键可加大步幅。',
  },
  undo: '撤销',
  redo: '重做',
  zoomIn: '放大',
  zoomOut: '缩小',
  zoomFit: '适合宽度',
  otherFile: '换一个文件',
  download: '下载 PDF',
  redacting: (page: number, pages: number) => `第 ${page} 页，共 ${pages} 页…`,
  checking: '正在检查…',
  page: (n: number) => `第 ${n} 页`,
  becomesPicture: '将变成图片',

  hint: '在需要消失的内容上拖动。在触摸屏上请先长按，或轻点“黑块”再把它移到位。',
  pictures: '带黑块的页面会存为图片：其中的文字将无法再选中或搜索。没有黑块的页面保持原样。',

  opposite: {
    click: '现在点按对角的位置。按 Esc 键取消。',
    tap: '现在轻点对角的位置。',
  },

  digitallySigned: '此文件带有数字签名。在新文件中该签名不再有效。',
  unlocked: '下载的文件将不带密码。发送给他人时请注意。',
  unreadable: (pages: string, count: number) => (count > 1
    ? `第 ${pages} 页无法完整读取，因此不能确定它们还带着什么。请在这几页上也各加一个黑块，哪怕只是在空白处加一个小的：这样它们也会变成图片。`
    : `第 ${pages} 页无法完整读取，因此不能确定它还带着什么。请在这一页也加一个黑块，哪怕只是在空白处加一个小的：这样它也会变成图片。`),
  undrawn: (page: number) => `文件未保存。第 ${page} 页在这里无法完整显示，保存后会缺少部分内容。请用其他程序将文档打印为 PDF，再试试新文件。`,
  noRoom: '浏览器在绘制页面时内存不足。请关闭其他标签页后重试。',
  saveFailed: '无法保存文件。你的黑块仍然保留。请重试。',
  unsaved: '你有尚未下载的黑块。要放弃吗？',

  done: '已下载并检查',
  checked: '已检查',
  nowPictures: (count: number) => `${count} 页现在是图片，黑块下面什么都没有。`,
  alsoPictures: (count: number) => `另有 ${count} 页现在也是图片。其中的图像与带黑块的页面是同一张，你遮住的内容原本还在里面，只是看不见。`,
  changed: (count: number) => `另有 ${count} 页现在也是图片，否则在新文件中看起来会不一样。`,
  closed: '新文件中仍有附件或其他数据，其中的内容无法搜索。你遮住的内容也可能在里面：',
  closedData: '未知类型的数据',
  closedFiles: '请打开附件自行查看。',
  closedNext: '如果在同一页上也加一个黑块，哪怕只是在空白处加一个小的，然后重新下载，该页就会变成图片，这些内容都不会进入新文件。',
  fontTells: '新文件中仍有一个字体，从中能看出黑块下面有过哪些字。别人可能由此猜出你遮住的内容：',
  searched: '已在新文件中搜索原先位于黑块下面的文字，没有找到：',
  searchedRest: '已在新文件的其余部分搜索原先位于黑块下面的文字，没有找到：',
  tooShort: '单个汉字、字母或数字几乎每一页都有，因此没有搜索。请自行查看：',
  unread: '文件没有说明“\ufffd”是哪个字，因此搜索可能漏掉了这些内容。请自行查看：',
  unreadOn: (pages: string) => `第 ${pages} 页上有些字，文件没有说明是哪个字，因此搜索可能漏掉了内容。请自行查看。`,
  nothingToSearch: '黑块下面没有可搜索的文字：页面是扫描件，或者黑块只遮住了图片和空白处。',
  renamed: '文件名中含有你遮住的内容，因此新文件用了另一个名称。',
  blind: '图片和扫描页面中的文字无法搜索，请自行查看这些内容。',
  dropped: '新文件不包含原文件的标题、作者和书签，也不包含附加到整个文档的文件。其余页面保留能看到的一切，包括批注和已填写的字段。',

  sticksOut: '你遮住的内容还有一部分能看到',
  sticksOutWhy: '黑块只遮住了这些文字的一部分，露在外面的部分可能足以让人读出或猜出其余内容：',
  coverAllNext: '把它们完全遮住，然后重新下载。',
  coverAll: '完全遮住',

  stillThere: '同样的文字在其他地方也有',
  stillThereWhy: '黑块下面已经什么都没有了。但你遮住的内容在别处也写着，在那里仍然可以读到：',
  outOfSight: '在文件的其他位置，例如图章里或页面可见部分之外',
  stillThereNext: '把那里也遮住，然后重新下载。',
  coverThere: '把那里也遮住',
  coveredThere: (count: number) => `已添加 ${count} 个黑块。请检查，然后重新下载。`,
  noneAdded: '没有添加黑块。如果还有未遮住的内容，请手动遮住，然后重新下载。',
  downloadAnyway: '按现状下载',
  shareAnyway: '按现状共享',

  unseen: '有内容无法显示',
  unseenOn: (pages: string, count: number) => `第 ${pages} 页有内容在这里无法显示，所以你可能没有看到。下载的文件中仍保留着这些内容。请用其他程序打开原文件，查看${count > 1 ? '这几页' : '这一页'}。如果其中有内容需要去掉，请用该程序将文档打印为 PDF，再用新文件重新开始。`,
};

export default texts;
