import type { Texts } from './en.ts';

const texts: Texts = {
  headline: '파일을 놓으면 바로 해결',
  lead: '설치도, 계정도, 결제도 필요 없어요. 파일은 브라우저 안에서 처리되며 절대 업로드되지 않아요.',
  drop: '여기에 파일 놓기',
  choose: '파일 선택',
  word: 'Word 파일은 아직 여기에서 열 수 없어요. Word, Pages 또는 Google Docs에서 열어 PDF로 저장한 다음 다시 놓아 주세요.',
  office: '이런 종류의 파일을 위한 도구는 아직 없어요. 파일을 만든 프로그램에서 열어 PDF로 저장한 다음 다시 놓아 주세요.',
  image: '이런 종류의 이미지를 위한 도구는 아직 없어요. 다른 프로그램에서 열어 PDF, JPG 또는 PNG로 저장한 다음 다시 놓아 주세요.',
  unsupported: '이런 종류의 파일을 위한 도구는 아직 없어요.',
  unsupportedTogether: '이 파일들을 함께 열 수 있는 도구가 없어요. 하나씩 시도해 보세요.',
  which: (name: string, count: number) => (count > 1 ? `파일 ${count}개로 무엇을 할까요?` : `${name} 파일로 무엇을 할까요?`),
  onlyTaken: (names: string, count: number) => `여기서는 한 번에 파일 ${count > 1 ? '두' : '한'} 개만 열 수 있어요. ${names} 외의 파일은 제외했어요.`,
  leftOut: (names: string) => `이 도구로는 ${names} 파일을 열 수 없어서 제외했어요.`,
  others: (count: number) => `다른 ${count}개`,
  tools: '도구',
  loading: '불러오는 중…',
  notFound: '그런 페이지는 없어요.',
  home: '처음으로',
  notYet: '언어가 아직 바뀌지 않았어요.',
  saveFirst: '작업 중인 것이 있다면 새로고침하기 전에 저장해 주세요.',
  licenses: '오픈소스 라이선스',
};

export default texts;
