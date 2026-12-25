import type { Texts } from './en.ts';

const texts: Texts = {
  cutOff: '文件不完整：图片缺了一部分。请重新下载或复制。',
  refused: '此浏览器不让网站读取它绘制的内容。图片会出错，所以没有生成。',
  allow: '请允许此网站使用画布（canvas）图像数据，然后重试。如果浏览器没有主动询问，请点击地址栏开头的小图片图标。',
  still: '仍未获得允许。如果浏览器既不询问，也不显示这样的图标，请换一个浏览器。',
  again: '重试',
};

export default texts;
