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
  leftOut: (names: string) => `이 도구로는 ${names} 파일을 열 수 없어서 제외했어요.`,
  tools: '도구',
  loading: '불러오는 중…',
  notFound: '그런 페이지는 없어요.',
  home: '처음으로',
  notYet: '언어가 아직 바뀌지 않았어요.',
  saveFirst: '작업 중인 것이 있다면 새로고침하기 전에 저장해 주세요.',
  insideApp: '이 페이지는 다른 앱 안에서 열려 있어서 파일이 저장되지 않을 수 있어요. 브라우저에서 열어 주세요:',
  copyAddress: '주소 복사',
  ready: (name: string) => `${name} 파일이 준비됐어요.`,
  noRoom: '브라우저에 공간이 없어서 파일을 저장하지 못했어요. 시크릿 창에는 공간이 적어요. 그 창의 다른 탭을 닫고 다시 시도하거나, 일반 창에서 사이트를 열어 주세요.',
  licenses: '오픈소스 라이선스',
};

export default texts;
