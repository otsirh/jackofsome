import type { Localized } from '@jackofsome/kit';

/**
 * What a page says if after some seconds there is still nothing on it: its first script did not come, or cannot run
 * in this browser. Nothing knows the language then, so the build writes all of them into the page, one under another.
 */
export const waiting: Localized<string> = {
  bg: 'Страницата още не се е отворила. Ако остане така, презареди я. Нужни са ѝ JavaScript и актуална версия на браузъра.',
  en: 'The page has not opened yet. If it stays like this, reload it. It needs JavaScript and an up-to-date browser.',
  de: 'Die Seite hat sich noch nicht geöffnet. Wenn es so bleibt, lade sie neu. Sie braucht JavaScript und einen aktuellen Browser.',
  es: 'La página aún no se ha abierto. Si sigue así, recárgala. Necesita JavaScript y un navegador actualizado.',
  fr: 'La page ne s’est pas encore ouverte. Si rien ne change, rechargez-la. Elle a besoin de JavaScript et d’un navigateur à jour.',
  it: 'La pagina non si è ancora aperta. Se resta così, ricaricala. Ha bisogno di JavaScript e di un browser aggiornato.',
  pl: 'Strona jeszcze się nie otworzyła. Jeśli nic się nie zmieni, odśwież ją. Wymaga JavaScriptu i aktualnej przeglądarki.',
  pt: 'A página ainda não abriu. Se continuar assim, recarregue-a. Ela precisa de JavaScript e de um navegador atualizado.',
  ro: 'Pagina nu s-a deschis încă. Dacă rămâne așa, reîncarc-o. Are nevoie de JavaScript și de un browser actualizat.',
  tr: 'Sayfa henüz açılmadı. Böyle kalırsa sayfayı yenileyin. Açılması için JavaScript ve güncel bir tarayıcı gerekir.',
  el: 'Η σελίδα δεν έχει ανοίξει ακόμη. Αν μείνει έτσι, φόρτωσέ την ξανά. Χρειάζεται JavaScript και ενημερωμένο πρόγραμμα περιήγησης.',
  ru: 'Страница ещё не открылась. Если ничего не изменится, обновите её. Для неё нужны JavaScript и современный браузер.',
  uk: 'Сторінка ще не відкрилася. Якщо нічого не зміниться, оновіть її. Для неї потрібні JavaScript і сучасний браузер.',
  ar: 'لم تُفتح الصفحة بعد. إذا بقيت هكذا، يُرجى إعادة تحميلها. تحتاج الصفحة إلى JavaScript ومتصفح حديث.',
  hi: 'पेज अभी तक नहीं खुला है। अगर ऐसा ही रहे, तो इसे रीलोड करें। इसके लिए JavaScript और अपडेट किया हुआ ब्राउज़र चाहिए।',
  zh: '页面尚未打开。如果一直这样，请重新加载。此页面需要 JavaScript 和较新的浏览器。',
  ja: 'ページがまだ開いていません。このまま変わらない場合は、再読み込みしてください。JavaScriptと新しいバージョンのブラウザが必要です。',
  ko: '페이지가 아직 열리지 않았어요. 계속 이대로면 새로고침해 주세요. JavaScript와 최신 브라우저가 필요해요.',
};
