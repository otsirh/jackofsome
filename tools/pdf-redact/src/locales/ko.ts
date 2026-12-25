import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: '여기에 PDF를 놓으세요',
  choose: 'PDF 선택',
  local: '파일은 브라우저 안에만 있고 절대 업로드되지 않아요.',
  why: '글자 위에 검은 상자를 그려도 글자는 지워지지 않아요. 파일에 그대로 남아 있어 복사할 수도 있어요. 여기서는 상자를 올린 페이지를 통째로 그림으로 다시 그리기 때문에 상자 아래에는 아무것도 남지 않아요.',
  opening: '여는 중…',
  openErrors: {
    invalid: '이 파일은 PDF로 열 수 없어요. 손상되었거나 다른 종류의 파일일 수 있어요.',
    word: 'Word 파일이에요. Word, Pages 또는 Google Docs에서 열어 PDF로 저장한 다음 여기에 놓아 주세요.',
    xfa: 'Adobe Reader에서만 열 수 있는 XFA 양식이에요. 거기에서 PDF로 인쇄한 다음 새 파일로 시도해 주세요.',
    'no-pages': '이 PDF에서 페이지를 찾을 수 없어요. PDF를 다시 만들거나 보낸 사람에게 새 파일을 요청해 주세요.',
  },

  box: '가림 상자',
  remove: '삭제',
  resize: '크기 조절',
  undo: '실행 취소',
  redo: '다시 실행',
  zoomIn: '확대',
  zoomOut: '축소',
  zoomFit: '너비에 맞춤',
  otherFile: '다른 파일',
  download: 'PDF 다운로드',
  redacting: (page: number, pages: number) => `${pages}페이지 중 ${page}페이지…`,
  checking: '확인하는 중…',
  page: (n: number) => `${n}페이지`,
  becomesPicture: '그림으로 바뀜',

  hint: '사라져야 할 부분 위를 드래그하세요. 터치 화면에서는 먼저 길게 누르거나, “가림 상자”를 탭한 다음 제자리로 옮기세요.',
  pictures: '가림 상자가 있는 페이지는 그림으로 저장돼요. 그 페이지의 글자는 더 이상 선택하거나 검색할 수 없어요. 상자가 없는 페이지는 그대로예요.',

  digitallySigned: '이 파일에는 디지털 서명이 있어요. 새 파일에서는 그 서명이 유효하지 않아요.',
  unlocked: '다운로드한 파일에는 암호가 없어요. 누구에게 보내는지 주의하세요.',
  unreadable: (pages: string) => `${pages}페이지는 끝까지 읽을 수 없어서 무엇이 함께 들어 있는지 확실하지 않아요. 이 페이지에도 빈 곳에 작게라도 가림 상자를 올려 주세요. 그러면 이 페이지도 그림으로 바뀌어요.`,
  noRoom: '페이지를 그리는 중에 브라우저 메모리가 부족해졌어요. 다른 탭을 닫고 다시 시도해 주세요.',
  saveFailed: '파일을 저장할 수 없어요. 가림 상자는 그대로 남아 있어요. 다시 시도해 주세요.',
  unsaved: '다운로드하지 않은 가림 상자가 있어요. 버릴까요?',

  done: '다운로드하고 확인했어요',
  nowPictures: (count: number) => `${count}페이지가 이제 그림이고, 가림 상자 아래에는 아무것도 없어요.`,
  searched: '가림 상자 아래에 있던 글자를 새 파일에서 검색했어요. 찾을 수 없어요:',
  nothingToSearch: '가림 상자 아래에 검색할 글자가 없었어요. 스캔한 페이지이거나 상자가 그림만 가리고 있어요.',
  renamed: '파일 이름에 가린 내용이 들어 있어서 새 파일은 다른 이름으로 저장돼요.',
  blind: '그림과 스캔한 페이지 안의 글자는 검색할 수 없어요. 그런 곳은 직접 살펴보세요.',
  dropped: '새 파일에는 원본의 제목, 작성자, 책갈피, 첨부 파일이 들어 있지 않아요. 가림 상자가 없는 페이지는 댓글과 입력한 필드까지 모두 그대로예요.',

  stillThere: '같은 글자가 다른 곳에도 있어요',
  stillThereWhy: '가림 상자 아래에는 아무것도 남지 않았어요. 하지만 가린 내용이 다른 곳에도 적혀 있고, 거기서는 아직 읽을 수 있어요:',
  outOfSight: '파일 안, 어떤 페이지에도 보이지 않는 곳',
  stillThereNext: '그곳도 가린 다음 다시 다운로드하세요.',
  coverThere: '그곳도 가리기',
  coveredThere: (count: number) => `가림 상자 ${count}개를 추가했어요. 확인한 다음 다시 다운로드하세요.`,
  noneAdded: '추가된 가림 상자가 없어요. 아직 가려지지 않은 곳이 있으면 직접 가린 다음 다시 다운로드하세요.',
  downloadAnyway: '이대로 다운로드',
};

export default texts;
