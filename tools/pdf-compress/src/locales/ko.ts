import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: '여기에 PDF를 놓으세요',
  choose: 'PDF 선택',
  local: '파일은 브라우저 안에만 있고 절대 업로드되지 않아요.',
  opening: '여는 중…',
  failures: {
    word: 'Word 파일이에요. PDF로 저장한 다음 다시 추가해 주세요.',
    xfa: '이 양식은 Adobe Reader에서만 열 수 있어요. 거기에서 PDF로 인쇄한 다음 새 파일을 추가해 주세요.',
    'no-pages': '이 PDF에서 페이지를 찾을 수 없어요. PDF를 다시 만들거나 보낸 사람에게 새 파일을 요청해 주세요.',
    invalid: 'PDF로 열 수 없어요. 손상되었거나 다른 종류의 파일일 수 있어요. 다른 프로그램에서 열리면 거기에서 PDF로 인쇄한 다음 새 파일을 추가해 주세요.',
  },
  limit: '파일 크기 최대',
  unreadable: (example: string) => `크기를 알아볼 수 없어요. ${example}처럼 입력해 주세요.`,
  other: '다른 파일',
  download: '다운로드',
  pages: (count: number) => `${count}페이지`,
  askLimit: '파일의 최대 크기를 입력해 주세요.',
  already: '파일이 이미 충분히 작아요.',
  working: '처리 중…',
  progress: (attempt: number, picture: number, pictures: number) => `${attempt}번째 시도: 이미지 ${picture}/${pictures}`,
  recoded: (count: number) => `이미지 ${count}개를 더 작게 다시 저장했어요.`,
  lossless: '잃은 것은 없어요. 파일을 더 촘촘하게 다시 저장했을 뿐이에요.',
  short: (limit: string) => `${limit}까지는 줄일 수 없어요. 이게 가장 작은 크기예요.`,
  cannot: '이 파일은 더 줄일 수 없어요.',
  rest: (size: string) => `파일 중 ${size}는 글자, 글꼴, 도면, 그대로 두는 종류의 이미지예요.`,
  floor: '이미지는 이 도구가 줄일 수 있는 만큼 줄였어요. 더 줄이면 작은 글씨를 읽을 수 없게 돼요.',
  gaveUp: '일부 이미지를 다시 저장하지 못했어요. 브라우저의 메모리가 부족할 수 있어요. 다른 브라우저나 컴퓨터에서 해 보세요.',
  broken: (count: number) => `파일 안의 이미지 ${count}개는 온전하지 않거나 손상되어 그대로 두었어요.`,
  failed: '파일을 줄이지 못했어요. 다른 프로그램에서 열리면 거기에서 PDF로 인쇄한 새 파일을 추가하거나 다른 브라우저를 사용해 주세요.',
  privateCopy: '이 파일을 만든 프로그램은 편집용 사본을 파일 안에 따로 넣어 둬요. 새 파일에는 그 사본이 들어 있지 않아요. 페이지는 똑같이 보이지만, 나중에 고칠 때를 위해 원본을 보관해 주세요.',
  digitallySigned: '이 파일에는 디지털 서명이 있어요. 새 파일에도 보이지만 더 이상 유효하지 않아요.',
  unlocked: '다운로드한 파일에는 암호가 없어요. 누구에게 보내는지 주의하세요.',
  kept: '글자는 글자로 남아서 그대로 검색하고 복사할 수 있어요. 파일 안의 이미지만 픽셀 수를 줄이고 조금 거칠게 다시 저장해요.',
};

export default texts;
