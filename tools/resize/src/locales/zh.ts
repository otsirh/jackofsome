import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: '将图片拖到这里',
  choose: '选择图片',
  local: '图片只留在你的浏览器中，绝不会上传。',
  format: '格式',
  maxBytes: '文件不超过',
  maxSide: '长边不超过',
  pixels: '像素',
  unreadable: (example: string) => `无法识别这个数值。请这样输入：${example}。`,
  add: '添加图片',
  download: '下载',
  downloadAll: '全部下载',
  packing: '正在准备…',
  remove: '移除',
  waiting: '等待中…',
  working: '处理中…',
  failures: {
    open: '此浏览器无法打开这张图片。',
    tooLarge: '这张图片对此浏览器来说太大了。请把长边上限设小一些。',
    packing: '无法把文件打包在一起。请逐个下载。',
  },
  before: '这是用之前的设置生成的。',
  capped: '此浏览器容不下这么大的图片，因此输出的图片变小了。',
  still: '动画会变成静态图片。',
  clean: '新文件不带任何相机信息，例如拍摄地点。',
};

export default texts;
