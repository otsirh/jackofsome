import type { Texts } from './en.ts';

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
  unsaved: '복사하거나 다운로드하지 않은 변경 사항이 있어요. 버릴까요?',
  canvas: '주석이 있는 이미지',
};

export default texts;
