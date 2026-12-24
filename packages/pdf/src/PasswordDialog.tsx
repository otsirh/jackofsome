import { defineMessages, Dialog, useMessages } from '@handy/kit';

const messages = defineMessages({
  bg: { title: 'Файлът е защитен с парола', password: 'Парола', wrong: 'Грешна парола. Опитай пак.', open: 'Отвори', cancel: 'Отказ' },
  en: { title: 'This file is password protected', password: 'Password', wrong: 'Wrong password. Try again.', open: 'Open', cancel: 'Cancel' },
});

interface Props {
  fileName: string;
  /** The previous attempt failed. */
  wrong: boolean;
  onPassword: (password: string) => void;
  onCancel: () => void;
}

export function PasswordDialog({ fileName, wrong, onPassword, onCancel }: Props) {
  const t = useMessages(messages);
  return (
    <Dialog title={t.title} onClose={onCancel}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const password = String(new FormData(event.currentTarget).get('password'));
          if (password) onPassword(password);
        }}
      >
        <p className="dialog-file">{fileName}</p>
        <label className="dialog-field">
          {t.password}
          <input name="password" type="password" autoFocus autoComplete="off" />
        </label>
        {wrong && <p className="error" role="alert">{t.wrong}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onCancel}>{t.cancel}</button>
          <button type="submit" className="btn btn-primary">{t.open}</button>
        </div>
      </form>
    </Dialog>
  );
}
