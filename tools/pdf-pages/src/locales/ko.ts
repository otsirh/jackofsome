import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'PDF 파일과 사진을 여기에 놓으세요',
  choose: '파일 선택',
  local: '파일은 브라우저 안에만 있고 절대 업로드되지 않아요.',
  opening: '여는 중…',
  failures: {
    word: 'Word 파일이에요. PDF로 저장한 다음 다시 추가해 주세요.',
    xfa: '이 양식은 Adobe Reader에서만 열 수 있어요. 거기에서 PDF로 인쇄한 다음 새 파일을 추가해 주세요.',
    invalid: 'PDF로 열 수 없어요. 손상되었거나 다른 종류의 파일일 수 있어요.',
    image: '이 브라우저에서는 해당 이미지를 열 수 없어요. JPG나 PNG로 시도해 보세요.',
  },
  add: '파일 추가',
  selectAll: '모두 선택',
  selectNone: '선택 해제',
  selected: (count: number) => `선택됨: ${count}`,
  rotate: '회전',
  remove: '삭제',
  keep: '선택한 페이지만 남기기',
  undo: '실행 취소',
  redo: '다시 실행',
  download: 'PDF 다운로드',
  saving: '저장 중…',
  hint: '페이지를 드래그해서 순서를 바꿔요. 휴대폰에서는 길게 누른 다음 드래그하세요.',
  empty: '남은 페이지가 없어요.',
  page: (number: number) => `${number}페이지`,
  from: (name: string, page: number) => `${name} (${page}쪽)`,
  earlier: '앞으로 이동',
  later: '뒤로 이동',
  dragging: (count: number) => `${count}페이지`,
  digitallySigned: '파일 중 하나에 디지털 서명이 있어요. 새 파일에도 보이지만 더 이상 유효하지 않아요.',
  unlocked: '다운로드한 파일에는 암호가 없어요. 누구에게 보내는지 주의하세요.',
  saveFailed: '파일을 저장할 수 없어요. 페이지는 그대로 남아 있어요.',
  sourceFailed: (name: string) => `${name} 파일이 손상되어 포함할 수 없어요. 해당 페이지를 삭제한 다음 다시 시도해 주세요.`,
  unsaved: '아직 페이지를 다운로드하지 않았어요. 버릴까요?',
};

export default texts;
