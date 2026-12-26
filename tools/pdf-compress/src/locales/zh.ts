import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: '将 PDF 拖到这里',
  choose: '选择 PDF',
  local: '文件只留在你的浏览器中，绝不会上传。',
  opening: '正在打开…',
  failures: {
    word: '这是 Word 文件。请存为 PDF 后重新添加。',
    xfa: '此表单只能用 Adobe Reader 打开。请在其中打印为 PDF，再添加新文件。',
    'no-pages': '此 PDF 中没有找到任何页面。请重新生成一份，或请发送者提供新文件。',
    invalid: '无法作为 PDF 打开。文件可能已损坏，或者是其他类型的文件。如果能用其他程序打开，请在其中打印为 PDF，再添加新文件。',
  },
  limit: '文件不超过',
  unreadable: (example: string) => `无法识别这个数值。请这样输入：${example}。`,
  other: '换一个文件',
  download: '下载',
  pages: (count: number) => `${count} 页`,
  askLimit: '请输入文件允许的最大大小。',
  already: '文件已经足够小了。',
  working: '处理中…',
  progress: (attempt: number, picture: number, pictures: number) => `第 ${attempt} 次尝试：第 ${picture} 张图片，共 ${pictures} 张`,
  recoded: (count: number) => `已将 ${count} 张图片重新保存为更小的尺寸。`,
  lossless: '没有任何损失：只是把文件存得更紧凑了。',
  short: (limit: string) => `无法压到 ${limit}。这已经是能做到的最小大小。`,
  cannot: '这个文件无法再压小。',
  rest: (size: string) => `文件中有 ${size} 是文字、字体、线条图和不作改动的图片类型。`,
  floor: '图片已经压到本工具允许的最小程度。再小的话，其中的小字就看不清了。',
  gaveUp: '有些图片无法重新保存：可能是浏览器内存不足。请换一个浏览器或在电脑上试试。',
  broken: (count: number) => `文件中有 ${count} 张图片不完整或已损坏，因此未作改动。`,
  failed: '无法压缩这个文件。如果能用其他程序打开，请在其中打印为 PDF 再添加新文件，或者换一个浏览器。',
  privateCopy: '创建这个文件的程序会在其中保存一份自己的副本，供编辑时使用。新文件不包含这份副本。页面看起来一样，但请保留原文件，以便日后修改。',
  digitallySigned: '这个文件带有数字签名。签名在新文件中仍可见，但不再有效。',
  unlocked: '下载的文件将不带密码。发送给他人时请注意。',
  kept: '文字仍是文字：照样可以搜索和复制。只有文件里的图片会重新保存，像素更少，细节略粗一些。',
};

export default texts;
