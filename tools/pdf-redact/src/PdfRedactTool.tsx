import { Dropzone, keepAsking, MissingNotice, useMessages, type FileFailure, type ToolProps } from '@jackofsome/kit';
import { loadPdfjs, PasswordDialog, useOtherReasons, whyNotOpened } from '@jackofsome/pdf';
import { useEffect, useState } from 'react';
import { Editor } from './Editor.tsx';
import { messages } from './messages.ts';
import { openPdf, type OpenedPdf } from './open.ts';
import css from './pdf-redact.module.css';

export { messages };

type State =
  | { step: 'choose'; error?: 'invalid' | 'other-lock' | 'word' | 'xfa' | 'no-pages' | 'missing' | 'browser' | FileFailure }
  | { step: 'opening' }
  | { step: 'password'; file: File; wrong: boolean }
  | { step: 'edit'; pdf: OpenedPdf };

export default function PdfRedactTool({ initialFile }: ToolProps) {
  const t = useMessages(messages);
  const otherReasons = useOtherReasons();
  const [state, setState] = useState<State>(initialFile ? { step: 'opening' } : { step: 'choose' });
  const [request, setRequest] = useState<{ file: File; password: string } | null>(
    initialFile && { file: initialFile, password: '' },
  );

  // Not for this screen, but for the first file.
  useEffect(() => keepAsking(loadPdfjs), []);
  useEffect(() => {
    if (!request) return;
    const leaving = new AbortController();
    let opened: OpenedPdf | null = null;
    setState({ step: 'opening' });
    openPdf(request.file, request.password, leaving.signal).then(
      (pdf) => {
        if (leaving.signal.aborted) return pdf.close();
        opened = pdf;
        setState({ step: 'edit', pdf });
      },
      (error: unknown) => {
        if (leaving.signal.aborted) return;
        console.error(error);
        const reason = whyNotOpened(error);
        if (reason === 'password' || reason === 'wrong-password') {
          setState({ step: 'password', file: request.file, wrong: reason === 'wrong-password' });
        } else {
          setState({ step: 'choose', error: reason });
        }
      },
    );
    return () => {
      leaving.abort();
      opened?.close();
    };
  }, [request]);

  const reset = () => {
    setRequest(null);
    setState({ step: 'choose' });
  };
  const choose = (file: File) => setRequest({ file, password: '' });

  if (state.step === 'edit') return <Editor pdf={state.pdf} onClose={reset} />;

  return (
    <main className={css.start}>
      {/* Here too while a file is being opened: if another one comes, that is the one that is meant. */}
      <Dropzone
        accept={['application/pdf']}
        title={state.step === 'opening' ? t.opening : t.dropTitle}
        action={t.choose}
        onFile={choose}
        opening={state.step === 'opening' ? request?.file : null}
      >
        <p className={css.muted}>{t.local}</p>
        {state.step === 'choose' && state.error && <p className="error" role="alert">{{ ...t.openErrors, ...otherReasons }[state.error]}</p>}
      </Dropzone>
      <p className={css.why}>{t.why}</p>
      {state.step === 'password' && (
        <PasswordDialog
          file={state.file} wrong={state.wrong} onCancel={reset}
          onPassword={(password) => setRequest({ file: state.file, password })}
        />
      )}
      <MissingNotice />
    </main>
  );
}
