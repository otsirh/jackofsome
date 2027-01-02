import type { Texts } from './en.ts';

const texts: Texts = {
  title: 'Este arquivo é protegido por senha',
  password: 'Senha',
  show: 'Mostrar senha',
  wrong: 'Senha incorreta. Tente de novo.',
  open: 'Abrir',
  cancel: 'Cancelar',
  otherLock: 'Este PDF está protegido. Só certas pessoas ou certos programas podem abri-lo, e aqui nenhuma senha o abre. Se ele abrir para você em outro programa e o proprietário permitir, salve por lá uma cópia sem essa proteção ou imprima-o em PDF, e abra o novo arquivo aqui.',
  notYet: 'Esta página ainda não pode ser mostrada por inteiro.',
  unread: 'Algo nesta página não pode ser mostrado aqui. Continua no arquivo.',
  unshown: 'Esta página não pode ser mostrada aqui. O conteúdo dela continua no arquivo.',
  pagesMissing: 'Este PDF não está completo: faltam algumas páginas. O novo arquivo terá só as páginas que restam. Se precisar das que faltam, baixe o PDF de novo ou peça outro a quem o enviou.',
  print: 'Para imprimir, baixe o PDF e imprima esse arquivo.',
  portfolio: 'Este PDF é um portfólio: os documentos dele são arquivos anexados, e esta ferramenta só trabalha com a capa. Salve os que você precisa com o Adobe Reader e abra-os aqui.',
  wrapper: 'Este PDF é só uma capa. O documento em si está dentro dele e está protegido: só certas pessoas ou certos programas podem abri-lo, esta ferramenta não. Se ele abrir para você em outro programa e o proprietário permitir, salve por lá uma cópia sem essa proteção ou imprima-o em PDF, e abra o novo arquivo aqui.',
  lockedFiles: 'Os arquivos anexados a este PDF são protegidos por senha. Eles não estarão no novo arquivo, mas você ainda pode abri-los a partir do original, por exemplo com o Adobe Reader.',
  formStopped: (pages: string, count: number) => `${count > 1 ? 'Nas páginas' : 'Na página'} ${pages}, o formulário não faz mais tudo sozinho, como calcular um total. Se você mudar algo ali, corrija também à mão o que depende disso.`,
};

export default texts;
