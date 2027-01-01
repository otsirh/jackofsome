import type { Texts } from './en.ts';

const texts: Texts = {
  title: '此文件受密码保护',
  password: '密码',
  show: '显示密码',
  wrong: '密码错误，请重试。',
  open: '打开',
  cancel: '取消',
  otherLock: '此 PDF 受保护，只有特定的人或程序才能打开，在这里用任何密码都打不开。如果能用其他程序打开，并且文件所有者允许，请在其中保存一份不受保护的副本，或打印为 PDF，再在这里打开新文件。',
  notYet: '此页暂时无法完整显示。',
  unread: '此页有部分内容在这里无法显示，但仍保留在文件中。',
  unshown: '此页在这里无法显示，其内容仍保留在文件中。',
  pagesMissing: '此 PDF 不完整：缺少部分页面。新文件将只包含剩下的页面。如果需要缺少的页面，请重新下载此 PDF，或请发送者提供新文件。',
  print: '如需打印，请下载 PDF，然后打印该文件。',
  portfolio: '此 PDF 是一个文件包（Portfolio）：其中的文档都是附件，这个工具只能处理它的封面。请用 Adobe Reader 保存需要的文档，再在这里打开。',
  wrapper: '此 PDF 只是一个封面。文档本身在它里面，并且受保护：只有特定的人或程序才能打开，这个工具打不开。如果能用其他程序打开，并且文件所有者允许，请在其中保存一份不受保护的副本，或打印为 PDF，再在这里打开新文件。',
  lockedFiles: '此 PDF 的附件受密码保护。新文件中不会包含它们，但仍可以从原文件中打开，例如用 Adobe Reader。',
  formStopped: (pages: string) => `第 ${pages} 页的表单不再自动完成所有事情，例如计算总额。如果你更改了其中的内容，请同时手动更正受其影响的部分。`,
};

export default texts;
