import type { Texts } from './en.ts';

const texts: Texts = {
  cutOff: 'Dosya tam değil: Görselin bir bölümü eksik. Dosyayı yeniden indirin veya kopyalayın.',
  mistake: 'Bu çizimde bir hata var, bu yüzden tarayıcılar onu gösteremiyor. Çizimi yapıldığı programda açıp yeniden kaydedin.',
  endless: 'Bu çizim parçalarını o kadar çok kez tekrarlıyor ki tarayıcı onu hiçbir zaman bitiremez. Çizimi yapıldığı programda PNG olarak kaydedin.',
  blank: 'Bu çizimde görülecek bir şey yok.',
  lacksPictures: 'Bu çizimdeki bazı resimler başka dosyalarda ve o dosyalar burada yok. Çizimin yapıldığı programda resimleri çizime gömüp yeniden kaydedin.',
  lacksFonts: (names: string, count: number) =>
    `Bu tarayıcıda ${names} ${count > 1 ? 'yazı tipleri' : 'yazı tipi'} yok, bu yüzden bu çizimdeki metin farklı görünüyor. Çizimin yapıldığı programda metni eğrilere (anahatlara) dönüştürüp yeniden kaydedin.`,
  animated: 'Animasyon sabit bir görsele dönüşür.',
  refused: 'Bu tarayıcı, sitenin çizdiklerini geri okumasına izin vermiyor. Görsel yanlış çıkacaktı, bu yüzden oluşturulmadı.',
  allow: 'Bu sitenin tuval (canvas) görüntü verilerini kullanmasına izin verip tekrar deneyin. Tarayıcı kendiliğinden sormazsa adres çubuğunun başındaki küçük resim simgesine tıklayın.',
  still: 'Hâlâ izin verilmedi. Tarayıcı sormuyor ve böyle bir simge de göstermiyorsa başka bir tarayıcı kullanın.',
  again: 'Tekrar dene',
};

export default texts;
