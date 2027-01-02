import { CopyButton, Sentence, useMessages } from '@jackofsome/kit';
import { inOrder } from './inOrder.tsx';
import css from './json.module.css';
import { messages } from './messages.ts';
import { inSentence } from './names.ts';
import { printJson } from './parse.ts';
import type { Selection } from './selection.ts';

interface Props {
  selection: Selection | null;
  /** With a change in the text the selection goes, also while the page does not show that yet. Nothing is copied then. */
  isCurrent: () => boolean;
  /** Called once the value of the first row is copied, which is all of the JSON. */
  onSaved: () => void;
}

/** Of a longer path only the end is shown. A key can be as long as a whole document. */
const MOST = 10_000;
const endOf = (path: string) => (path.length > MOST ? `…${path.slice(-MOST).replace(/^[\udc00-\udfff]/, '')}` : path);

/**
 * The line above the tree: the path of the selected row or why it has none, and what can be copied of it. With none selected,
 * it says what a click on a row is for.
 *
 * It is there from the start and always as high, whatever is in it. A line that came with the click would move the tree
 * away from under the pointer, and the next click would select another row. So what is not shown keeps its room.
 */
export function SelectedRow({ selection, isCurrent, onSaved }: Props) {
  const t = useMessages(messages);
  const copy = (text: (selection: Selection) => string | null) => () => (selection && isCurrent() ? text(selection) : null);
  const isAll = selection?.path === '';
  const repeated = selection?.repeated;
  return (
    <div className={css.selection} data-empty={!selection || undefined}>
      {/* A screen reader reads out whatever comes new into the result. The hint is no news when it is back. */}
      <p aria-live="off">{t.hint}</p>
      <div>
        {/* A new one for every row, so that a long path is seen from its end again. The buttons stay, and are not read out again with it. */}
        <div key={selection?.place} className={repeated === undefined ? css.path : `${css.path} ${css.noPath}`} tabIndex={0}>
          {repeated !== undefined ? <p><Sentence>{t.noPath(inSentence(repeated))}</Sentence></p>
            : selection?.path ? <code translate="no">{inOrder(endOf(selection.path))}</code>
            : <span>{selection && t.root}</span>}
        </div>
        <div className={css.group}>
          <CopyButton about={selection?.node} label={t.copyPath} off={isAll || repeated !== undefined} text={copy(({ path }) => path)} />
          <CopyButton
            about={selection?.node} label={t.copyValue} onCopied={isAll ? onSaved : undefined}
            text={copy(({ node }) => (node.kind === 'string' ? node.value : printJson(node, '  ')))}
          />
        </div>
      </div>
    </div>
  );
}
