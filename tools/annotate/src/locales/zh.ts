import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: '按 ⌘V 或 Ctrl+V 粘贴截图，或将图片拖到这里',
  choose: '选择图片',
  paste: '粘贴',
  local: '图片只留在你的浏览器中，绝不会上传。',
  openFailed: '此浏览器无法打开该图片。请试试 PNG 或 JPG。',
  nothingToPaste: '没有已拷贝的图片，或浏览器不允许访问。请试试 ⌘V 或 Ctrl+V。',
  tools: {
    select: '选择', arrow: '箭头', box: '方框', ellipse: '圆形', marker: '高亮',
    pen: '画笔', text: '文本', step: '编号', hide: '遮盖', crop: '裁剪',
  },
  hints: {
    select: '点按某个对象即可移动或修改。',
    arrow: '朝你想指出的位置拖动。',
    box: '拖动框住图片的一部分。',
    ellipse: '拖动圈出图片的一部分。',
    marker: '在想突出显示的内容上拖动。',
    pen: '随意涂画。',
    text: '点按要写字的位置。',
    step: '点按放置下一个编号。',
    hide: '在不想让人看到的内容上拖动。它会被完全遮住，无法从成品图片中恢复。',
    crop: '拖动框选要保留的部分。',
  },
  colors: { red: '红色', yellow: '黄色', green: '绿色', blue: '蓝色', black: '黑色', white: '白色' },
  sizes: ['细', '中', '粗'],
  undo: '撤销',
  redo: '重做',
  remove: '删除',
  uncrop: '恢复完整图片',
  other: '换一张图片',
  copy: '拷贝',
  copied: '已拷贝',
  copyFailed: '浏览器不允许拷贝。请改为下载图片。',
  download: '下载',
  downloadFailed: '无法存储图片。你的修改仍然保留。请试着裁剪出较小的部分。',
  tooLarge: '这张图片对此浏览器来说太大了。你的修改仍然保留。请试着裁剪出较小的部分。',
  capped: '此浏览器容不下这么大的图片，因此输出的图片变小了。',
  unsaved: '你有尚未拷贝或下载的修改。要放弃吗？',
  canvas: '带标注的图片',
};

export default texts;
