import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: '이미지를 여기에 놓으세요',
  choose: '이미지 선택',
  local: '이미지는 브라우저 안에만 있고 절대 업로드되지 않아요.',
  format: '형식',
  maxBytes: '파일 크기 최대',
  maxSide: '긴 변 최대',
  pixels: 'px',
  unreadable: (example: string) => `크기를 알아볼 수 없어요. ${example}처럼 입력해 주세요.`,
  add: '이미지 추가',
  download: '다운로드',
  downloadAll: '모두 다운로드',
  packing: '준비 중…',
  remove: '제거',
  waiting: '대기 중…',
  working: '처리 중…',
  failures: {
    open: '이 브라우저에서는 이 이미지를 열 수 없어요.',
    tooLarge: '이 이미지는 이 브라우저에서 처리하기에 너무 커요. 긴 변 최댓값을 줄여 보세요.',
    packing: '파일을 하나로 묶지 못했어요. 하나씩 다운로드해 주세요.',
  },
  before: '이것은 이전 설정으로 만든 거예요.',
  capped: '이 브라우저에서는 이렇게 큰 이미지를 다룰 수 없어서 더 작게 저장했어요.',
  still: '애니메이션은 정지 이미지가 돼요.',
  clean: '새 파일에는 촬영 위치 같은 카메라 정보가 전혀 들어 있지 않아요.',
};

export default texts;
