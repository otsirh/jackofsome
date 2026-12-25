import { Dropzone, isWordFile, useMessages, usePastedFile, type ToolProps } from '@jackofsome/kit';
import { OpenError, PasswordDialog } from '@jackofsome/pdf';
import { useEffect, useState } from 'react';
import { Editor } from './editor/Editor.tsx';
import { openPdf, type OpenedPdf } from './engine/open.ts';
import { messages } from './messages.ts';
import css from './pdf-sign.module.css';

type State =
  | { step: 'choose'; error?: 'invalid' | 'word' | 'xfa' | 'no-pages' }
  | { step: 'opening' }
  | { step: 'password'; file: File; wrong: boolean }
  | { step: 'edit'; pdf: OpenedPdf };

export default function PdfSignTool({ initialFile }: ToolProps) {
  const t = useMessages(messages);
  const [state, setState] = useState<State>(initialFile ? { step: 'opening' } : { step: 'choose' });
  const [request, setRequest] = useState<{ file: File; password: string } | null>(
    initialFile && { file: initialFile, password: '' },
  );

  useEffect(() => {
    if (!request) return;
    let stale = false;
    let opened: OpenedPdf | null = null;
    setState({ step: 'opening' });
    openPdf(request.file, request.password).then(
      (pdf) => {
        if (stale) return pdf.close();
        opened = pdf;
        setState({ step: 'edit', pdf });
      },
      (error: unknown) => {
        if (stale) return;
        console.error(error);
        const reason = error instanceof OpenError ? error.reason : 'invalid';
        if (reason === 'password' || reason === 'wrong-password') {
          setState({ step: 'password', file: request.file, wrong: reason === 'wrong-password' });
        } else {
          setState({ step: 'choose', error: reason });
        }
      },
    );
    return () => {
      stale = true;
      opened?.close();
    };
  }, [request]);

  const reset = () => {
    setRequest(null);
    setState({ step: 'choose' });
  };
  const choose = (file: File) => (isWordFile(file) ? setState({ step: 'choose', error: 'word' }) : setRequest({ file, password: '' }));
  // Only while nothing is open: a paste must not take the place of a document that is being filled in.
  usePastedFile((file) => {
    if (state.step === 'choose') choose(file);
  });

  if (state.step === 'edit') return <Editor pdf={state.pdf} onClose={reset} />;
  if (state.step === 'opening') return <p className={css.center}>{t.opening}</p>;

  return (
    <main className={css.start}>
      <Dropzone
        accept={['application/pdf']}
        title={t.dropTitle}
        action={t.choose}
        onFile={choose}
      >
        <p className={css.muted}>{t.local}</p>
        {state.step === 'choose' && state.error && <p className="error" role="alert">{t.openErrors[state.error]}</p>}
      </Dropzone>
      {state.step === 'password' && (
        <PasswordDialog
          fileName={state.file.name} wrong={state.wrong} onCancel={reset}
          onPassword={(password) => setRequest({ file: state.file, password })}
        />
      )}
    </main>
  );
}
