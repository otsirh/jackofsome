import type { Texts } from './en.ts';

const texts: Texts = {
  headline: '拖入文件，轻松搞定',
  lead: '无需安装，无需账号，无需付费。文件在你的浏览器中处理，绝不会上传。',
  drop: '将文件拖到这里',
  choose: '选择文件',
  word: '这里暂时无法打开 Word 文件。请在 Word、Pages 或 Google 文档中打开，存为 PDF 后再拖进来。',
  office: '暂时还没有处理这类文件的工具。请在创建它的程序中打开，存为 PDF 后再拖进来。',
  image: '暂时还没有处理这类图片的工具。请在其他程序中打开，存为 PDF、JPG 或 PNG 后再拖进来。',
  unsupported: '暂时还没有处理这类文件的工具。',
  unsupportedTogether: '没有工具能同时打开这些文件。请逐个尝试。',
  which: (name: string, count: number) => (count > 1 ? `要如何处理这 ${count} 个文件？` : `要如何处理 ${name}？`),
  leftOut: (names: string) => `这个工具无法打开 ${names}，因此已略过。`,
  tools: '工具',
  loading: '正在加载…',
  notFound: '没有这个页面。',
  home: '返回首页',
  notYet: '语言尚未切换。',
  saveFirst: '如果你正在处理文件，请在重新加载前保存。',
  insideApp: '此页面是在其他应用中打开的，文件可能无法从这里保存。请在浏览器中打开：',
  copyAddress: '拷贝地址',
  ready: (name: string) => `${name} 已准备好。`,
  noRoom: '文件没有保存，因为浏览器没有足够的空间。无痕窗口的空间很小。请关闭其中的其他标签页后重试，或在普通窗口中打开本网站。',
  licenses: '开源许可',
};

export default texts;
