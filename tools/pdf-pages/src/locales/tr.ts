import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'PDF dosyalarını ve fotoğrafları buraya bırakın',
  choose: 'Dosya seç',
  local: 'Dosyalar tarayıcınızda kalır. Hiçbir yere yüklenmez.',
  opening: 'Açılıyor…',
  goOnWithout: (count: number) => (count > 1 ? 'Onlarsız devam et' : 'Onsuz devam et'),
  failures: {
    word: 'Bu bir Word dosyası. PDF olarak kaydedip tekrar ekleyin.',
    xfa: 'Bu formu yalnızca Adobe Reader açabilir. Oradan PDF olarak yazdırıp yeni dosyayı ekleyin.',
    'no-pages': 'Bu PDF’te hiç sayfa bulunamadı. Yeniden oluşturun ya da gönderenden yenisini isteyin.',
    invalid: 'PDF olarak açılamıyor. Hasarlı veya farklı türde bir dosya olabilir. Başka bir programda açılıyorsa oradan PDF olarak yazdırıp yeni dosyayı ekleyin.',
    image: 'Bu tarayıcı görseli açamıyor. JPG veya PNG deneyin.',
  },
  add: 'Dosya ekle',
  selectAll: 'Tümünü seç',
  selectNone: 'Seçimi temizle',
  selected: (count: number) => `Seçili: ${count}`,
  rotate: 'Döndür',
  remove: 'Sil',
  keep: 'Yalnızca seçilileri tut',
  undo: 'Geri al',
  redo: 'Yinele',
  download: 'PDF indir',
  saving: 'Kaydediliyor…',
  hint: 'Sıralamak için sayfaları sürükleyin. Telefonda basılı tutup sürükleyin.',
  empty: 'Hiç sayfa kalmadı.',
  page: (number: number) => `Sayfa ${number}`,
  from: (name: string, page: number) => `${name}, s. ${page}`,
  earlier: 'Başa doğru taşı',
  later: 'Sona doğru taşı',
  dragging: (count: number) => `${count} sayfa`,
  digitallySigned: 'Dosyalardan birinde dijital imza var. İmza yeni dosyada görünse bile artık geçerli değildir.',
  unlocked: 'İndirilen dosyada parola olmayacak. Kime gönderdiğinize dikkat edin.',
  attached: (names: string, count: number) => (count === 1
    ? `Hiçbir sayfada görünmeyen ekli bir dosya var: ${names}. Silinen bir sayfada ne olduğunu ele verebileceği için yeni dosyaya yalnızca siz eklerseniz girer.`
    : `Hiçbir sayfada görünmeyen ekli dosyalar var: ${names}. Silinen bir sayfada ne olduğunu ele verebilecekleri için yeni dosyaya yalnızca siz eklerseniz girer.`),
  include: 'Yeni dosyaya ekle',
  saveFailed: 'Dosya kaydedilemedi. Sayfalarınız hâlâ burada.',
  sourceFailed: (name: string) => `“${name}” dosyası eklenemedi. Sayfalarını silip tekrar deneyin.`,
  stillThere: (pages: string) => `Sayfa ${pages} hâlâ silinen bir sayfanın bir parçasını içeriyor. Görünmüyor, ama dosyayı alan kişi onu oradan çıkarabilir.`,
  asPicture: 'Resim olarak kaydedilen sayfa aynı görünür ve başka bir şey içermez. Ancak metni artık seçilemez ve bağlantıları çalışmaz.',
  savePicture: 'Resim olarak kaydet',
  downloadAnyway: 'Olduğu gibi indir',
  unsaved: 'Sayfalarınızı indirmediniz. Silinsin mi?',
};

export default texts;
