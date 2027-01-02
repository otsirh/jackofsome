import type { Texts } from './en.ts';

const move = '按方向键移动，同时按住 Shift 键可加大步幅。';
const leave = '按 Delete 键删除，按 Esc 键返回工具。';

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
  twoFingers: '用两根手指可以移动图片。',

  opposite: {
    click: '现在点按对角的位置。按 Esc 键取消。',
    tap: '现在轻点对角的位置。',
  },
  target: {
    click: '现在点按箭头要指向的位置。按 Esc 键取消。',
    tap: '现在轻点箭头要指向的位置。',
  },

  keys: {
    put: '不用鼠标时，按 Enter 键，它就会出现在中间。',
    crop: '不用鼠标时，按 Enter 键，中间会出现一个框。',
    select: '不用鼠标时，按 Tab 键移到该对象。',
    pen: '绘画需要用鼠标、手指或触控笔。',
    typing: '写完后按 Esc 键。',
    arrow: `${move}按 Tab 键可移到它的两端。${leave}`,
    area: `${move}按 Tab 键可移到各个角。${leave}`,
    text: `按 Enter 键打开文本。${move}${leave}`,
    other: `${move}${leave}`,
    frame: `${move}按 Tab 键可移到各个角。按 Enter 键裁剪图片，按 Esc 键保持原样。`,
    handle: move,
  },
  names: { marker: '高亮部分', pen: '画笔线条', step: (n: number) => `编号 ${n}`, hide: '遮盖部分', frame: '要保留的部分' },
  ends: ['起点', '尖端'],
  corners: ['左上角', '右上角', '右下角', '左下角'],
  removed: '已删除。',
  cropped: '图片已裁剪。',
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
  tooLong: '文字太长，图片放不下，末尾部分会缺失。请缩短文字。',
  unsaved: '你有尚未拷贝或下载的修改。要放弃吗？',
  canvas: '带标注的图片',
};

export default texts;
