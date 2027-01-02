import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Solte um PDF aqui',
  choose: 'Escolher PDF',
  local: 'O arquivo fica no seu navegador. Ele nunca é enviado.',
  why: 'Uma tarja preta desenhada sobre o texto não o remove: o texto continua no arquivo e ainda pode ser copiado. Aqui, cada página marcada é redesenhada como imagem, e não sobra nada embaixo das tarjas.',
  opening: 'Abrindo…',
  openErrors: {
    invalid: 'Não dá para abrir este arquivo como PDF. Pode estar danificado ou ser outro tipo de arquivo. Se ele abrir em outro programa, imprima-o em PDF por lá e tente com o novo arquivo.',
    word: 'Este é um arquivo do Word. Abra no Word, Pages ou Documentos Google, salve como PDF e solte aqui.',
    xfa: 'Este é um formulário XFA, que só o Adobe Reader abre. Imprima-o em PDF por lá e tente com o novo arquivo.',
    'no-pages': 'Nenhuma página foi encontrada neste PDF. Crie-o de novo ou peça outro a quem o enviou.',
  },

  box: 'Tarja',
  remove: 'Excluir',
  corners: ['Canto superior esquerdo', 'Canto superior direito', 'Canto inferior direito', 'Canto inferior esquerdo'],
  removed: 'Excluído.',
  /** What the keyboard does with a box, and with a corner of it. */
  keys: {
    box: 'Use as setas do teclado para mover, com Shift em passos maiores. Com Tab você chega aos cantos. Delete exclui, e Esc leva de volta às ferramentas.',
    corner: 'Use as setas do teclado para mover, com Shift em passos maiores.',
  },
  undo: 'Desfazer',
  redo: 'Refazer',
  zoomIn: 'Aumentar zoom',
  zoomOut: 'Diminuir zoom',
  zoomFit: 'Ajustar à largura',
  otherFile: 'Outro arquivo',
  download: 'Baixar PDF',
  redacting: (page: number, pages: number) => `Página ${page} de ${pages}…`,
  checking: 'Verificando…',
  page: (n: number) => `Página ${n}`,
  becomesPicture: 'Vira imagem',

  hint: 'Arraste sobre o que precisa sumir. Em tela sensível ao toque, primeiro toque e segure, ou toque em “Tarja” e leve-a até o lugar.',
  pictures: 'Uma página com tarja é salva como imagem: o texto dela não pode mais ser selecionado nem pesquisado. As páginas sem tarja ficam como estão.',

  opposite: {
    click: 'Agora clique no canto oposto. Esc cancela.',
    tap: 'Agora toque no canto oposto.',
  },

  digitallySigned: 'Este arquivo tem assinatura digital. No novo arquivo ela não é mais válida.',
  unlocked: 'O arquivo baixado não terá senha. Veja bem para quem você o envia.',
  unreadable: (pages: string, count: number) => (count > 1
    ? `As páginas ${pages} não podem ser lidas por inteiro, então não dá para saber ao certo o que elas carregam. Coloque uma tarja em cada uma delas também, mesmo pequena e em um canto vazio: assim elas também viram imagens.`
    : `A página ${pages} não pode ser lida por inteiro, então não dá para saber ao certo o que ela carrega. Coloque uma tarja nela também, mesmo pequena e em um canto vazio: assim ela também vira imagem.`),
  undrawn: (page: number) => `O arquivo não foi salvo. A página ${page} não pode ser mostrada por inteiro aqui, e parte dela se perderia. Imprima o documento em PDF por outro programa e tente com o novo arquivo.`,
  noRoom: 'O navegador ficou sem memória ao desenhar uma página. Feche outras abas e tente de novo.',
  saveFailed: 'Não foi possível salvar o arquivo. Suas tarjas continuam aqui. Tente de novo.',
  unsaved: 'Há tarjas que não foram baixadas. Descartar?',

  done: 'Baixado e verificado',
  checked: 'Verificado',
  nowPictures: (count: number) => (count === 1 ? '1 página agora é uma imagem, sem nada embaixo das tarjas.' : `${count} páginas agora são imagens, sem nada embaixo das tarjas.`),
  alsoPictures: (count: number) => (count === 1
    ? 'Mais 1 página agora é uma imagem. Ela tinha a mesma figura que uma página com tarja, por isso o que você cobriu ainda estava nela, sem aparecer.'
    : `Mais ${count} páginas agora são imagens. Elas tinham a mesma figura que uma página com tarja, por isso o que você cobriu ainda estava nelas, sem aparecer.`),
  changed: (count: number) => (count === 1
    ? 'Mais 1 página agora é uma imagem. Do contrário, ela ficaria diferente no novo arquivo.'
    : `Mais ${count} páginas agora são imagens. Do contrário, elas ficariam diferentes no novo arquivo.`),
  closed: 'No novo arquivo ainda há anexos ou outros dados em que não dá para pesquisar. O que você cobriu também pode estar ali:',
  closedData: 'dados de tipo desconhecido',
  closedFiles: 'Abra os anexos e confira-os por conta própria.',
  closedNext: 'Se você colocar uma tarja na mesma página também, mesmo pequena e em um canto vazio, e baixar de novo, a página vira imagem e nada disso vai para o novo arquivo.',
  fontTells: 'No novo arquivo ainda há uma fonte que revela quais letras estavam embaixo das tarjas. Com isso, alguém pode adivinhar o que você cobriu:',
  searched: 'O novo arquivo foi pesquisado em busca do texto que estava embaixo das tarjas. Ele não está mais lá:',
  searchedRest: 'O resto do novo arquivo foi pesquisado em busca do texto que estava embaixo das tarjas. Ele não está mais lá:',
  tooShort: 'Uma letra ou um algarismo isolado aparece em quase todas as páginas, por isso não foi pesquisado. Procure-os por conta própria:',
  unread: 'O arquivo não informa qual letra é “\ufffd”, por isso a pesquisa pode ter deixado passar estes textos. Procure-os por conta própria:',
  unreadOn: (pages: string, count: number) => `${count > 1 ? 'Nas páginas' : 'Na página'} ${pages}, o arquivo nem sempre informa qual é a letra, por isso a pesquisa pode ter deixado passar algo. Confira ${count > 1 ? 'essas páginas' : 'essa página'} por conta própria.`,
  nothingToSearch: 'Não havia texto embaixo das tarjas para pesquisar: a página é digitalizada ou as tarjas cobrem apenas imagens e áreas vazias.',
  renamed: 'O nome do arquivo continha o que você cobriu, por isso o novo arquivo tem outro nome.',
  blind: 'Não dá para pesquisar texto dentro de imagens e páginas digitalizadas. Confira essas por conta própria.',
  dropped: 'O novo arquivo não leva o título, o autor nem os marcadores do original, nem os arquivos anexados ao documento como um todo. As outras páginas mantêm tudo o que mostram, inclusive comentários e campos preenchidos.',

  sticksOut: 'Parte do que você cobriu ainda aparece',
  sticksOutWhy: 'As tarjas cobrem estes textos só em parte, e o que aparece ao lado pode bastar para ler ou adivinhar o resto:',
  coverAllNext: 'Cubra tudo por inteiro e baixe de novo.',
  coverAll: 'Cobrir por inteiro',

  stillThere: 'O mesmo texto também está em outros lugares',
  stillThereWhy: 'Não sobrou nada embaixo das tarjas. Mas o que você cobriu também está escrito em outros lugares, onde ainda pode ser lido:',
  outOfSight: 'em outra parte do arquivo, por exemplo em um carimbo ou fora da parte visível de uma página',
  stillThereNext: 'Cubra lá também e baixe de novo.',
  coverThere: 'Cobrir lá também',
  coveredThere: (count: number) => `Tarjas adicionadas: ${count}. Confira o resultado e baixe de novo.`,
  noneAdded: 'Nenhuma tarja foi adicionada. Se algo ainda estiver descoberto, cubra à mão e baixe de novo.',
  downloadAnyway: 'Baixar como está',
  shareAnyway: 'Compartilhar como está',

  unseen: 'Nem tudo pode ser mostrado',
  unseenOn: (pages: string, count: number) => `${count > 1 ? 'Nas páginas' : 'Na página'} ${pages} há algo que não pode ser mostrado aqui, por isso talvez você não tenha visto. Continua no arquivo que você baixa. Abra o original em outro programa e veja ${count > 1 ? 'essas páginas' : 'essa página'}. Se algo ali precisar desaparecer, imprima o documento em PDF por esse programa e recomece com o novo arquivo.`,
};

export default texts;
