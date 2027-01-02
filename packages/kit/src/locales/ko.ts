import type { Texts } from './en.ts';

const texts: Texts = {
  copy: '복사',
  copied: '복사됨',
  copyFailed: '실패함',
  openFile: '파일 열기',
  opening: '여는 중…',
  clear: '지우기',
  earlier: '이전 텍스트는 사라지지 않았어요.',
  bringBack: '되돌리기',
  show: '보기',
  close: '닫기',
  notText: '텍스트 파일이 아니에요.',
  notOpened: '이 브라우저에서 파일을 열지 못했어요. 페이지를 새로고침한 다음 다시 시도해 주세요. 그래도 안 되면 브라우저를 업데이트하거나 다른 브라우저를 사용해 주세요.',
  saveFirst: '작업 중인 것이 있다면 새로고침하기 전에 저장해 주세요.',
  outdated: '파일에 마지막 변경 사항이 들어 있지 않아요. 다시 다운로드하세요.',
  onlyTaken: (names: string, count: number) => `여기서는 한 번에 파일 ${count > 1 ? '두' : '한'} 개만 열 수 있어요. ${names} 외의 파일은 제외했어요.`,
  others: (count: number) => `다른 ${count}개`,
  fileFailures: {
    folder: '이것은 폴더예요. 폴더를 열고 필요한 파일을 놓아 주세요.',
    noRoom: '이 파일은 이 브라우저에서 열기에 너무 커요. 다른 브라우저나 더 작은 파일로 시도해 보세요.',
    nothing: '이 폴더에는 여기에서 열 수 있는 파일이 없어요.',
    tooMany: '이 폴더와 그 안의 폴더에 파일이 너무 많아요. 더 작은 폴더나 필요한 파일만 놓아 주세요.',
    unreadable: '파일을 읽을 수 없었어요. 선택한 뒤에 옮겨지거나 삭제되거나 바뀌었을 수 있어요. 다시 선택해 주세요.',
  },
  late: () => '파일이 아직 도착하지 않았어요. 클라우드나 다른 컴퓨터에서 오는 중일 수 있어요. 도착하는 대로 이어서 진행할게요.',
  fileList: {
    download: '다운로드',
    downloadAll: '모두 다운로드',
    share: '공유',
    packing: '준비 중…',
    packingFailed: '파일을 하나로 묶지 못했어요. 하나씩 다운로드해 주세요.',
    remove: '제거',
    waiting: '대기 중…',
    before: '이것은 이전 설정으로 만든 거예요.',
  },
  characters: {
    tab: '탭',
    noBreak: (code: string) => `줄 바꿈하지 않는 공백(${code})`,
    space: (code: string) => `특수 공백(${code})`,
    unseen: (code: string) => `보이지 않는 문자(${code})`,
    other: (code: string) => `특수 문자(${code})`,
    wide: '전각',
    narrow: '반각',
  },
};

export default texts;
