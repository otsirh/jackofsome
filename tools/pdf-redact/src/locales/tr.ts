import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Buraya bir PDF bırakın',
  choose: 'PDF seç',
  local: 'Dosya tarayıcınızda kalır. Hiçbir yere yüklenmez.',
  why: 'Metnin üzerine çizilen siyah bir kutu onu silmez: Metin dosyada kalır ve hâlâ kopyalanabilir. Burada işaretlediğiniz her sayfa resim olarak yeniden çizilir, böylece kutuların altında hiçbir şey kalmaz.',
  opening: 'Açılıyor…',
  openErrors: {
    invalid: 'Bu dosya PDF olarak açılamıyor. Hasarlı veya farklı türde bir dosya olabilir. Başka bir programda açılıyorsa oradan PDF olarak yazdırıp yeni dosyayı deneyin.',
    word: 'Bu bir Word dosyası. Word, Pages veya Google Dokümanlar’da açın, PDF olarak kaydedip buraya bırakın.',
    xfa: 'Bu bir XFA formu ve yalnızca Adobe Reader açabilir. Oradan PDF olarak yazdırıp yeni dosyayı deneyin.',
    'no-pages': 'Bu PDF’de hiç sayfa bulunamadı. Yeniden oluşturun ya da gönderenden yenisini isteyin.',
  },

  box: 'Kutu',
  remove: 'Sil',
  corners: ['Sol üst köşe', 'Sağ üst köşe', 'Sağ alt köşe', 'Sol alt köşe'],
  removed: 'Silindi.',
  /** What the keyboard does with a box, and with a corner of it. */
  keys: {
    box: 'Ok tuşlarıyla taşıyın, daha büyük adımlar için Shift tuşunu basılı tutun. Tab tuşu köşelerine götürür. Delete siler, Esc araçlara geri götürür.',
    corner: 'Ok tuşlarıyla taşıyın, daha büyük adımlar için Shift tuşunu basılı tutun.',
  },
  undo: 'Geri al',
  redo: 'Yinele',
  zoomIn: 'Yakınlaştır',
  zoomOut: 'Uzaklaştır',
  zoomFit: 'Genişliğe sığdır',
  otherFile: 'Başka dosya',
  download: 'PDF indir',
  redacting: (page: number, pages: number) => `Sayfa ${page} / ${pages}…`,
  // The mark says where this word may be parted: it can be wider than the button that it is on.
  checking: 'Denet\u00adleniyor…',
  page: (n: number) => `Sayfa ${n}`,
  becomesPicture: 'Resme dönüşecek',

  hint: 'Kaybolması gerekenin üzerinde sürükleyin. Dokunmatik ekranda önce basılı tutun veya “Kutu”ya dokunup yerine taşıyın.',
  pictures: 'Kutu konan sayfa resim olarak kaydedilir: Metni artık seçilemez ve aranamaz. Kutu olmayan sayfalar olduğu gibi kalır.',

  opposite: {
    click: 'Şimdi karşı köşeye tıklayın. Esc iptal eder.',
    tap: 'Şimdi karşı köşeye dokunun.',
  },

  digitallySigned: 'Bu dosyada dijital imza var. Yeni dosyada imza artık geçerli değildir.',
  unlocked: 'İndirilen dosyada parola olmayacak. Kime gönderdiğinize dikkat edin.',
  unreadable: (pages: string, count: number) => (count > 1
    ? `${pages} numaralı sayfalar tam olarak okunamıyor, bu yüzden yanlarında ne taşıdıkları kesin değil. Her birine bir kutu koyun (boş bir yerde küçük bir kutu da olur), o zaman onlar da resme dönüşür.`
    : `Sayfa ${pages} tam olarak okunamıyor, bu yüzden yanında ne taşıdığı kesin değil. Ona da bir kutu koyun (boş bir yerde küçük bir kutu da olur), o zaman o da resme dönüşür.`),
  undrawn: (page: number) => `Dosya kaydedilmedi. Sayfa ${page} burada tam olarak gösterilemiyor ve bir kısmı kaybolacaktı. Belgeyi başka bir programdan PDF olarak yazdırıp yeni dosyayı deneyin.`,
  noRoom: 'Tarayıcının bir sayfayı çizerken belleği yetmedi. Diğer sekmeleri kapatıp tekrar deneyin.',
  saveFailed: 'Dosya kaydedilemedi. Kutularınız hâlâ burada. Tekrar deneyin.',
  unsaved: 'İndirmediğiniz kutular var. Silinsin mi?',

  done: 'İndirildi ve denetlendi',
  checked: 'Denetlendi',
  nowPictures: (count: number) => `${count} sayfa resme dönüştü; kutuların altında hiçbir şey yok.`,
  alsoPictures: (count: number) => `${count} sayfa daha resme dönüştü. Kutu konan bir sayfayla aynı görseli içeriyor, bu yüzden örttüğünüz şey görünmese de hâlâ oradaydı.`,
  changed: (count: number) => `${count} sayfa daha resme dönüştü. Yoksa yeni dosyada farklı görünürdü.`,
  closed: 'Yeni dosyada hâlâ içinde arama yapılamayan ekli dosyalar veya başka veriler var. Örttüğünüz şey onların içinde de olabilir:',
  closedData: 'türü bilinmeyen veri',
  closedFiles: 'Ekli dosyaları açıp kendiniz gözden geçirin.',
  closedNext: 'Aynı sayfaya da bir kutu koyup yeniden indirirseniz (boş bir yerde küçük bir kutu da olur), sayfa resme dönüşür ve bunların hiçbiri yeni dosyaya girmez.',
  fontTells: 'Yeni dosyada hâlâ kutuların altında hangi harflerin olduğunu belli eden bir yazı tipi var. Biri buradan neyi örttüğünüzü tahmin edebilir:',
  searched: 'Yeni dosyada, kutuların altındaki metin arandı. Artık yok:',
  searchedRest: 'Yeni dosyanın geri kalanında, kutuların altındaki metin arandı. Orada artık yok:',
  tooShort: 'Tek bir harf ya da rakam neredeyse her sayfada bulunur, bu yüzden aranmadı. Bunları kendiniz arayın:',
  unread: 'Dosya “\ufffd” yerinde hangi harfin olduğunu belirtmiyor, bu yüzden arama bunları atlamış olabilir. Bunları kendiniz arayın:',
  unreadOn: (pages: string, count: number) => `Dosya, ${count > 1 ? `${pages} numaralı sayfalardaki` : `sayfa ${pages} üzerindeki`} her karakterin hangi harf olduğunu belirtmiyor, bu yüzden arama orada bir şeyi atlamış olabilir. ${count > 1 ? 'Oraları' : 'Orayı'} kendiniz gözden geçirin.`,
  nothingToSearch: 'Kutuların altında aranacak metin yoktu: Sayfa taranmış ya da kutular yalnızca resimleri ve boş yerleri örtüyor.',
  renamed: 'Dosyanın adında örttüğünüz bilgi vardı, bu yüzden yeni dosyanın adı farklı.',
  blind: 'Resimlerin ve taranmış sayfaların içindeki metin aranamaz. Onları kendiniz gözden geçirin.',
  dropped: 'Yeni dosyada özgün dosyanın başlığı, yazarı ve yer imleri ile belgenin tamamına eklenmiş dosyalar yer almaz. Diğer sayfalar, yorumlar ve doldurulmuş alanlar dahil, üzerlerinde görünen her şeyi korur.',

  sticksOut: 'Örttüğünüz şeyin bir kısmı hâlâ görünüyor',
  sticksOutWhy: 'Kutular bunları yalnızca kısmen örtüyor. Kutunun yanından görünen kısım, kalanını okumaya veya tahmin etmeye yetebilir:',
  coverAllNext: 'Tamamını örtün ve yeniden indirin.',
  coverAll: 'Tamamını ört',

  stillThere: 'Aynı metin başka yerlerde de var',
  stillThereWhy: 'Kutuların altında hiçbir şey kalmadı. Ancak örttüğünüz şey başka yerlerde de yazıyor ve orada hâlâ okunabiliyor:',
  outOfSight: 'dosyanın başka bir yerinde, örneğin bir damgada ya da bir sayfanın görünen kısmının dışında',
  stillThereNext: 'Orada da örtün ve yeniden indirin.',
  coverThere: 'Orada da ört',
  coveredThere: (count: number) => `Eklenen kutu: ${count}. Sonucu gözden geçirin ve yeniden indirin.`,
  noneAdded: 'Hiç kutu eklenmedi. Hâlâ açıkta kalan bir şey varsa elle örtün ve yeniden indirin.',
  downloadAnyway: 'Olduğu gibi indir',
  shareAnyway: 'Olduğu gibi paylaş',

  unseen: 'Her şey gösterilemiyor',
  unseenOn: (pages: string, count: number) => `${count > 1 ? `${pages} numaralı sayfalarda` : `Sayfa ${pages} üzerinde`} burada gösterilemeyen bir şey var, bu yüzden onu görmemiş olabilirsiniz. İndirdiğiniz dosyada kalır. Özgün dosyayı başka bir programda açıp ${count > 1 ? 'o sayfalara' : 'o sayfaya'} bakın. Orada kaybolması gereken bir şey varsa belgeyi o programdan PDF olarak yazdırıp yeni dosyayla baştan başlayın.`,
};

export default texts;
