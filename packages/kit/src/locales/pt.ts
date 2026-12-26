import type { Texts } from './en.ts';

const texts: Texts = {
  copy: 'Copiar',
  copied: 'Copiado',
  copyFailed: 'Não foi possível copiar',
  openFile: 'Abrir arquivo',
  clear: 'Limpar',
  notText: 'Este não é um arquivo de texto.',
  notOpened: 'Este navegador não conseguiu abrir o arquivo. Recarregue a página e tente de novo. Se não adiantar, atualize o navegador ou use outro.',
  saveFirst: 'Se estiver trabalhando em algo, salve antes de recarregar.',
  fileFailures: {
    folder: 'Isto é uma pasta. Abra a pasta e solte o arquivo de que você precisa.',
    nothing: 'Não há nada nesta pasta que possa ser aberto aqui.',
    tooMany: 'Há arquivos demais nesta pasta e nas subpastas. Solte uma pasta menor ou só os arquivos de que você precisa.',
    unreadable: 'Não foi possível ler o arquivo. Talvez ele tenha sido movido, excluído ou alterado depois de escolhido. Escolha o arquivo de novo.',
  },
};

export default texts;
