import { defineMessages } from '@handy/kit';

export const messages = defineMessages({
  bg: {
    headline: 'Пусни файл и свърши работата',
    lead: 'Без инсталиране, без регистрация, без плащане. Файловете се обработват в браузъра и не се качват никъде.',
    drop: 'Пусни файлове тук',
    choose: 'Избери файлове',
    word: 'Word файловете още не се отварят тук. Отвори го в Word, Pages или Google Docs, запази го като PDF и го пусни отново.',
    unsupported: 'Още няма инструмент за този вид файл.',
    unsupportedTogether: 'Няма инструмент, който да отвори тези файлове заедно. Опитай с един по един.',
    which: (name: string, count: number) => (count > 1 ? `Какво да направим с тези ${count} файла?` : `Какво да направим с ${name}?`),
    tools: 'Инструменти',
    loading: 'Зареждане…',
    crashed: 'Нещо се счупи. Презареди страницата и опитай пак.',
    notFound: 'Няма такава страница.',
    home: 'Към началото',
  },
  en: {
    headline: 'Drop a file, get it done',
    lead: 'Nothing to install, no account, no payment. Files are processed in your browser and are never uploaded.',
    drop: 'Drop files here',
    choose: 'Choose files',
    word: 'Word files cannot be opened here yet. Open it in Word, Pages or Google Docs, save it as a PDF and drop it again.',
    unsupported: 'There is no tool for this kind of file yet.',
    unsupportedTogether: 'No tool can open these files together. Try them one at a time.',
    which: (name: string, count: number) => (count > 1 ? `What should we do with these ${count} files?` : `What should we do with ${name}?`),
    tools: 'Tools',
    loading: 'Loading…',
    crashed: 'Something broke. Reload the page and try again.',
    notFound: 'There is no such page.',
    home: 'Back to start',
  },
});
