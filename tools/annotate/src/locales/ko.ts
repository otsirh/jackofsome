import type { Texts } from './en.ts';

const move = '화살표 키로 옮기고, Shift 키를 함께 누르면 더 크게 움직여요.';
const leave = 'Delete 키를 누르면 삭제되고, Esc 키를 누르면 도구로 돌아가요.';

const texts: Texts = {
  dropTitle: '⌘V 또는 Ctrl+V로 스크린샷을 붙여넣거나 여기에 이미지를 놓으세요',
  choose: '이미지 선택',
  paste: '붙여넣기',
  local: '이미지는 브라우저 안에만 있고 절대 업로드되지 않아요.',
  openFailed: '이 브라우저에서는 해당 이미지를 열 수 없어요. PNG나 JPG로 시도해 보세요.',
  nothingToPaste: '복사한 이미지가 없거나 브라우저에서 접근을 허용하지 않아요. ⌘V 또는 Ctrl+V를 눌러 보세요.',
  tools: {
    select: '선택', arrow: '화살표', box: '사각형', ellipse: '원', marker: '형광펜',
    pen: '펜', text: '텍스트', step: '번호', hide: '가리기', crop: '자르기',
  },
  hints: {
    select: '옮기거나 바꾸려는 항목을 클릭하세요.',
    arrow: '가리키려는 곳을 향해 드래그하세요.',
    box: '이미지의 일부를 둘러싸듯 드래그하세요.',
    ellipse: '이미지의 일부를 둘러싸듯 드래그하세요.',
    marker: '강조하려는 부분 위를 드래그하세요.',
    pen: '자유롭게 그려 보세요.',
    text: '글을 쓸 위치를 클릭하세요.',
    step: '클릭해서 다음 번호를 놓으세요.',
    hide: '보이면 안 되는 부분 위를 드래그하세요. 완전히 가려지며 완성된 이미지에서는 복구할 수 없어요.',
    crop: '남길 부분을 둘러싸듯 드래그하세요.',
  },
  twoFingers: '두 손가락으로 이미지를 움직일 수 있어요.',

  opposite: {
    click: '이제 반대쪽 모서리를 클릭하세요. Esc 키로 취소해요.',
    tap: '이제 반대쪽 모서리를 탭하세요.',
  },
  target: {
    click: '이제 화살표가 가리킬 곳을 클릭하세요. Esc 키로 취소해요.',
    tap: '이제 화살표가 가리킬 곳을 탭하세요.',
  },

  keys: {
    put: '마우스 없이 하려면 Enter 키를 누르세요. 가운데에 나타나요.',
    crop: '마우스 없이 하려면 Enter 키를 누르세요. 가운데에 틀이 나타나요.',
    select: '마우스 없이 하려면 Tab 키로 항목까지 이동하세요.',
    pen: '그리려면 마우스, 손가락 또는 펜이 필요해요.',
    typing: '다 쓰면 Esc 키를 누르세요.',
    arrow: `${move} Tab 키를 누르면 양 끝으로 가요. ${leave}`,
    area: `${move} Tab 키를 누르면 모서리로 가요. ${leave}`,
    text: `Enter 키로 텍스트를 열어요. ${move} ${leave}`,
    other: `${move} ${leave}`,
    frame: `${move} Tab 키를 누르면 모서리로 가요. Enter 키를 누르면 이미지를 자르고, Esc 키를 누르면 그대로 둬요.`,
    handle: move,
  },
  names: { marker: '형광펜 표시', pen: '펜으로 그린 선', step: (n: number) => `번호 ${n}`, hide: '가린 부분', frame: '남길 부분' },
  ends: ['시작점', '화살촉'],
  corners: ['왼쪽 위 모서리', '오른쪽 위 모서리', '오른쪽 아래 모서리', '왼쪽 아래 모서리'],
  removed: '삭제했어요.',
  cropped: '이미지를 잘랐어요.',
  colors: { red: '빨강', yellow: '노랑', green: '초록', blue: '파랑', black: '검정', white: '흰색' },
  sizes: ['얇게', '보통', '굵게'],
  undo: '실행 취소',
  redo: '다시 실행',
  remove: '삭제',
  uncrop: '전체 이미지 되돌리기',
  other: '다른 이미지',
  copy: '복사',
  copied: '복사됨',
  copyFailed: '브라우저에서 복사를 허용하지 않았어요. 대신 이미지를 다운로드해 주세요.',
  download: '다운로드',
  downloadFailed: '이미지를 저장할 수 없어요. 변경 사항은 그대로 남아 있어요. 더 작은 부분으로 잘라 보세요.',
  tooLarge: '이 이미지는 이 브라우저에서 처리하기에 너무 커요. 변경 사항은 그대로 남아 있어요. 더 작은 부분으로 잘라 보세요.',
  capped: '이 브라우저에서는 이렇게 큰 이미지를 다룰 수 없어서 크기를 줄였어요.',
  tooLong: '글이 너무 길어 이미지에 다 들어가지 않고, 끝부분이 빠져요. 내용을 줄여 주세요.',
  unsaved: '복사하거나 다운로드하지 않은 변경 사항이 있어요. 버릴까요?',
  canvas: '주석이 있는 이미지',
};

export default texts;
