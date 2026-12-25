import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Buraya bir PDF bırakın',
  choose: 'PDF seç',
  local: 'Dosya tarayıcınızda kalır. Hiçbir yere yüklenmez.',
  why: 'Metnin üzerine çizilen siyah bir kutu onu silmez: metin dosyada kalır ve hâlâ kopyalanabilir. Burada işaretlediğiniz her sayfa resim olarak yeniden çizilir, böylece kutuların altında hiçbir şey kalmaz.',
  opening: 'Açılıyor…',
  openErrors: {
    invalid: 'Bu dosya PDF olarak açılamıyor. Hasarlı veya farklı türde bir dosya olabilir.',
    word: 'Bu bir Word dosyası. Word, Pages veya Google Dokümanlar’da açın, PDF olarak kaydedip buraya bırakın.',
    xfa: 'Bu bir XFA formu ve yalnızca Adobe Reader açabilir. Oradan PDF olarak yazdırıp yeni dosyayı deneyin.',
    'no-pages': 'Bu PDF’te hiç sayfa bulunamadı. Yeniden oluşturun ya da gönderenden yenisini isteyin.',
  },

  box: 'Kutu',
  remove: 'Sil',
  resize: 'Yeniden boyutlandır',
  undo: 'Geri al',
  redo: 'Yinele',
  zoomIn: 'Yakınlaştır',
  zoomOut: 'Uzaklaştır',
  zoomFit: 'Genişliğe sığdır',
  otherFile: 'Başka dosya',
  download: 'PDF indir',
  redacting: (page: number, pages: number) => `Sayfa ${page} / ${pages}…`,
  checking: 'Denetleniyor…',
  page: (n: number) => `Sayfa ${n}`,
  becomesPicture: 'Resme dönüşecek',

  hint: 'Kaybolması gerekenin üzerinde sürükleyin. Dokunmatik ekranda önce basılı tutun veya “Kutu”ya dokunup yerine taşıyın.',
  pictures: 'Kutu konan sayfa resim olarak kaydedilir: metni artık seçilemez ve aranamaz. Kutu olmayan sayfalar olduğu gibi kalır.',

  digitallySigned: 'Bu dosyada dijital imza var. Yeni dosyada imza artık geçerli değildir.',
  unlocked: 'İndirilen dosyada parola olmayacak. Kime gönderdiğinize dikkat edin.',
  unreadable: (pages: string) => `Sayfa ${pages} tam olarak okunamıyor, bu yüzden yanında ne taşıdığı kesin değil. Ona da bir kutu koyun; boş bir yerde küçük bir kutu da olur: o zaman o da resme dönüşür.`,
  undrawn: (page: number) => `Dosya kaydedilmedi. Sayfa ${page} burada tam olarak gösterilemiyor ve bir kısmı kaybolacaktı. Belgeyi başka bir programdan PDF olarak yazdırıp yeni dosyayı deneyin.`,
  noRoom: 'Tarayıcının bir sayfayı çizerken belleği yetmedi. Diğer sekmeleri kapatıp tekrar deneyin.',
  saveFailed: 'Dosya kaydedilemedi. Kutularınız hâlâ burada. Tekrar deneyin.',
  unsaved: 'İndirmediğiniz kutular var. Silinsin mi?',

  done: 'İndirildi ve denetlendi',
  nowPictures: (count: number) => `${count} sayfa artık resim; kutuların altında hiçbir şey yok.`,
  alsoPictures: (count: number) => `${count} sayfa daha artık resim. Kutu konan bir sayfayla aynı görseli içeriyor, bu yüzden örttüğünüz şey görünmese de hâlâ oradaydı.`,
  searched: 'Yeni dosyada, kutuların altındaki metin arandı. Artık yok:',
  tooShort: 'Tek bir harf ya da rakam neredeyse her sayfada bulunur, bu yüzden aranmadı. Bunları kendiniz arayın:',
  unread: 'Dosya “\ufffd” yerinde hangi harfin olduğunu belirtmiyor, bu yüzden arama bunları atlamış olabilir. Bunları kendiniz arayın:',
  unreadOn: (pages: string) => `Dosya, sayfa ${pages} üzerindeki her karakterin hangi harf olduğunu belirtmiyor, bu yüzden arama orada bir şeyi atlamış olabilir. Orayı kendiniz gözden geçirin.`,
  nothingToSearch: 'Kutuların altında aranacak metin yoktu: sayfa taranmış ya da kutular yalnızca resimleri örtüyor.',
  renamed: 'Dosyanın adında örttüğünüz bilgi vardı, bu yüzden yeni dosyanın adı farklı.',
  blind: 'Resimlerin ve taranmış sayfaların içindeki metin aranamaz. Onları kendiniz gözden geçirin.',
  dropped: 'Yeni dosyada özgün dosyanın başlığı, yazarı, yer imleri ve ekli dosyaları yer almaz. Diğer sayfalar, yorumlar ve doldurulmuş alanlar dahil, üzerlerinde görünen her şeyi korur.',

  stillThere: 'Aynı metin başka yerlerde de var',
  stillThereWhy: 'Kutuların altında hiçbir şey kalmadı. Ancak örttüğünüz şey başka yerlerde de yazıyor ve orada hâlâ okunabiliyor:',
  outOfSight: 'dosyanın başka bir yerinde, örneğin bir damgada ya da bir sayfanın görünen kısmının dışında',
  stillThereNext: 'Orada da örtün ve yeniden indirin.',
  coverThere: 'Orada da ört',
  coveredThere: (count: number) => `Eklenen kutu: ${count}. Sonucu gözden geçirin ve yeniden indirin.`,
  noneAdded: 'Hiç kutu eklenmedi. Hâlâ açıkta kalan bir şey varsa elle örtün ve yeniden indirin.',
  downloadAnyway: 'Olduğu gibi indir',
};

export default texts;
