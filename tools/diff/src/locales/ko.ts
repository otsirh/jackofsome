import type { Texts } from './en.ts';

const texts: Texts = {
  left: '이전 버전',
  right: '새 버전',
  placeholder: '텍스트를 붙여넣거나 파일을 놓으세요',
  swap: '좌우 바꾸기',
  swapped: '좌우를 바꿨어요.',
  ignoreCase: '대소문자 무시',
  ignoreSpaces: '공백 무시',
  split: '나란히 보기',
  unified: '한 열로 보기',
  empty: '양쪽에 텍스트를 넣으면 차이점이 보여요.',
  identical: '두 텍스트가 완전히 같아요.',
  filesDiffer: '두 텍스트는 완전히 같지만 파일은 달라요.',
  equivalent: '표시할 차이가 없어요. 줄 끝 문자나 무시하기로 한 부분만 달라요.',
  none: '표시할 차이가 없어요.',
  inPieces: (letter: string, lines: string) => `“${letter}” 같은 일부 글자가 두 버전에서 다르게 저장되어 있어요(새 버전의 줄: ${lines}). 읽는 사람에게는 같지만 프로그램은 구별할 수 있어요.`,
  besides: '그 밖에는 줄 끝 문자나 무시하기로 한 부분만 달라요.',
  lineEnds: (lines: string) => `줄 끝 문자도 달라요(새 버전의 줄: ${lines}).`,
  mark: (isNew: boolean) => `${isNew ? '새' : '이전'} 버전만 바이트 순서 표시(BOM)로 시작해요. 프로그램에 파일을 읽는 방법을 알려 주는 표시로, 텍스트에서는 보이지 않아요. 이 표시가 필요한 프로그램도 있고, 이 표시 때문에 오류가 나는 프로그램도 있어요.`,
  encodings: (older: string, newer: string) => `두 파일의 인코딩이 달라요(읽을 때 사용한 인코딩: 이전 버전 ${older}, 새 버전 ${newer}). 둘을 혼동하는 프로그램에서는 글자가 깨져 보여요.`,
  tooDifferent: '텍스트가 너무 크고 많이 달라서 여기에서는 비교할 수 없어요. 일부만 나눠서 시도해 보세요.',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && `${changed}줄 변경`,
      added && `${added}줄 추가`,
      removed && `${removed}줄 삭제`,
    ].filter(Boolean).join(', '),
  folded: (count: number) => `변경 없는 ${count}줄 더 보기`,
  more: (count: number) => `${count}줄 더 보기`,
  unchanged: (count: number) => `변경 없는 ${count}줄`,
  missing: (count: number) => `나머지 ${count}줄은 인쇄되지 않았어요`,
  kinds: { changed: '변경됨', added: '추가됨', removed: '삭제됨' },
};

export default texts;
