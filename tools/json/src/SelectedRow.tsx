import { CopyButton, useMessages } from '@jackofsome/kit';
import css from './json.module.css';
import { messages } from './messages.ts';
import { printJson } from './parse.ts';
import type { Selection } from './Tree.tsx';

interface Props {
  selection: Selection | null;
  /** With a change in the text the selection goes, also while the page does not show that yet. Nothing is copied then. */
  isCurrent: () => boolean;
}

/**
 * The line above the tree: the path of the selected row, and what can be copied of it. With none selected, it says what a
 * click on a row is for.
 *
 * It is there from the start and always as high, whatever is in it. A line that came with the click would move the tree
 * away from under the pointer, and the next click would select another row. So what is not shown keeps its room.
 */
export function SelectedRow({ selection, isCurrent }: Props) {
  const t = useMessages(messages);
  const copy = (text: (selection: Selection) => string) => () => (selection && isCurrent() ? text(selection) : null);
  return (
    <div className={css.selection} data-empty={!selection || undefined}>
      {/* A screen reader reads out whatever comes new into the result. The hint is no news when it is back. */}
      <p aria-live="off">{t.hint}</p>
      <div>
        {/* A new one for every row, so that a long path is seen from its end again. The buttons stay, and are not read out again with it. */}
        <div key={selection?.path} className={css.path} tabIndex={0}><code>{selection && (selection.path || t.root)}</code></div>
        <div className={css.group}>
          <CopyButton about={selection?.node} label={t.copyPath} off={selection?.path === ''} text={copy(({ path }) => path)} />
          <CopyButton about={selection?.node} label={t.copyValue} text={copy(({ node }) => (node.kind === 'string' ? node.value : printJson(node, '  ')))} />
        </div>
      </div>
    </div>
  );
}
