import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Buraya bir PDF bırakın',
  choose: 'PDF seç',
  local: 'Dosya tarayıcınızda kalır. Hiçbir yere yüklenmez.',
  opening: 'Açılıyor…',
  failures: {
    word: 'Bu bir Word dosyası. PDF olarak kaydedip tekrar ekleyin.',
    xfa: 'Bu formu yalnızca Adobe Reader açabilir. Oradan PDF olarak yazdırıp yeni dosyayı ekleyin.',
    'no-pages': 'Bu PDF’te hiç sayfa bulunamadı. Yeniden oluşturun ya da gönderenden yenisini isteyin.',
    invalid: 'PDF olarak açılamıyor. Hasarlı veya farklı türde bir dosya olabilir. Başka bir programda açılıyorsa oradan PDF olarak yazdırıp yeni dosyayı ekleyin.',
  },
  limit: 'Dosya boyutu en fazla',
  unreadable: (example: string) => `Bu boyut okunamadı. Şöyle yazın: ${example}.`,
  other: 'Başka dosya',
  download: 'İndir',
  pages: (count: number) => `${count} sayfa`,
  askLimit: 'Dosyanın en fazla ne kadar büyük olabileceğini yazın.',
  already: 'Dosya zaten yeterince küçük.',
  working: 'İşleniyor…',
  progress: (attempt: number, picture: number, pictures: number) => `Deneme ${attempt}: görsel ${picture}/${pictures}`,
  recoded: (count: number) => `${count} görsel daha küçük olarak yeniden kaydedildi.`,
  lossless: 'Hiçbir şey kaybolmadı: dosya yalnızca daha sıkı paketlendi.',
  short: (limit: string) => `${limit} boyutuna inilemiyor. Dosya bundan daha küçük olamıyor.`,
  cannot: 'Bu dosya küçültülemiyor.',
  rest: (size: string) => `Dosyanın ${size} kadarı metin, yazı tipi, çizim ve olduğu gibi bırakılan türden görseller.`,
  floor: 'Görseller bu aracın yaptığı en küçük boyutta. Daha da küçülürse içlerindeki küçük yazılar okunmaz olur.',
  gaveUp: 'Bazı görseller yeniden kaydedilemedi: tarayıcının belleği yetmiyor olabilir. Başka bir tarayıcıda veya bilgisayarda deneyin.',
  broken: (count: number) => `Dosyadaki ${count} görsel eksik veya hasarlı, bu yüzden olduğu gibi bırakıldı.`,
  failed: 'Dosya küçültülemedi. Başka bir programda açılıyorsa oradan PDF olarak yazdırıp yeni dosyayı ekleyin veya başka bir tarayıcı kullanın.',
  privateCopy: 'Bu dosyayı oluşturan program, düzenleme için dosyada kendi kopyasını da saklar. Yeni dosyada bu kopya yer almaz. Sayfalar aynı görünür, ama sonraki değişiklikler için özgün dosyayı saklayın.',
  digitallySigned: 'Bu dosyada dijital imza var. İmza yeni dosyada görünür ama artık geçerli olmaz.',
  unlocked: 'İndirilen dosyada parola olmayacak. Kime gönderdiğinize dikkat edin.',
  kept: 'Metin, metin olarak kalır: aranabilir ve kopyalanabilir. Yalnızca dosyadaki görseller daha az pikselle ve biraz daha kaba olarak yeniden kaydedilir.',
};

export default texts;
