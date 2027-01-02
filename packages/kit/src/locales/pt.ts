import type { Texts } from './en.ts';

const texts: Texts = {
  copy: 'Copiar',
  copied: 'Copiado',
  copyFailed: 'Falhou',
  undone: 'Desfeito.',
  redone: 'Refeito.',
  openFile: 'Abrir arquivo',
  opening: 'Abrindo…',
  clear: 'Limpar',
  earlier: 'Seu texto anterior não se perdeu.',
  bringBack: 'Trazer de volta',
  onlyPart: (file: string) => `Este texto é grande demais para editar aqui${file && ` (${file})`}. A caixa mostra só uma parte dele, mas todo o resto da página usa o texto inteiro.`,
  show: 'Mostrar',
  close: 'Fechar',
  notText: 'Este não é um arquivo de texto.',
  notOpened: 'Este navegador não conseguiu abrir o arquivo. Recarregue a página e tente de novo. Se não adiantar, atualize o navegador ou use outro.',
  saveFirst: 'Se estiver trabalhando em algo, salve antes de recarregar.',
  outdated: 'O arquivo foi criado sem suas últimas alterações. Baixe de novo.',
  onlyTaken: (names: string, count: number) =>
    `Aqui só dá para abrir ${count > 1 ? 'dois arquivos' : 'um arquivo'} por vez. Tudo menos ${names} ficou de fora.`,
  others: (count: number) => `mais ${count}`,
  fileFailures: {
    folder: 'Isto é uma pasta. Abra a pasta e solte o arquivo de que você precisa.',
    noRoom: 'Este arquivo é grande demais para este navegador. Tente com outro navegador ou com um arquivo menor.',
    nothing: 'Não há nada nesta pasta que possa ser aberto aqui.',
    tooMany: 'Há arquivos demais nesta pasta e nas subpastas. Solte uma pasta menor ou só os arquivos de que você precisa.',
    unreadable: 'Não foi possível ler o arquivo. Talvez ele tenha sido movido, excluído ou alterado depois de escolhido. Escolha o arquivo de novo.',
  },
  late: (count: number) => (count > 1
    ? 'Os arquivos ainda não chegaram. Talvez ainda estejam a caminho, vindos da nuvem ou de outro computador. Continuaremos com eles assim que chegarem.'
    : 'O arquivo ainda não chegou. Talvez ainda esteja a caminho, vindo da nuvem ou de outro computador. Continuaremos com ele assim que chegar.'),
  fileList: {
    download: 'Baixar',
    downloadAll: 'Baixar tudo',
    share: 'Compartilhar',
    // The mark says where this word may be parted: it can be wider than the button that it is on.
    packing: 'Prepa\u00adrando…',
    packingFailed: 'Não foi possível juntar os arquivos. Baixe um por um.',
    remove: 'Remover',
    waiting: 'Aguardando…',
    before: 'Isto foi feito com as configurações anteriores.',
    now: 'agora',
    becomes: (before, after) => `${before}, agora ${after}`,
  },
  characters: {
    tab: 'tabulação',
    noBreak: (code: string) => `espaço não separável (${code})`,
    space: (code: string) => `espaço especial (${code})`,
    unseen: (code: string) => `caractere invisível (${code})`,
    other: (code: string) => `caractere especial (${code})`,
    wide: 'forma larga',
    narrow: 'forma estreita',
  },
};

export default texts;
