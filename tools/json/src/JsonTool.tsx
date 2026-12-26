import { CopyButton, downloadBytes, showInText, TextPane, useMessages, type ToolProps } from '@jackofsome/kit';
import { useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react';
import css from './json.module.css';
import { messages } from './messages.ts';
import { parseLater, printJson, type JsonNode, type Problem } from './parse.ts';
import { Tree, type Selection } from './Tree.tsx';

type View = 'tree' | 'formatted' | 'minified';

export default function JsonTool({ initialFile }: ToolProps) {
  const t = useMessages(messages);
  const [source, setSource] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);

  // Typing does not wait for a large text to be parsed and shown. Until then the page shows the text from before, and the
  // buttons beside it can be pressed. What they do goes by `latest`, the text in the box.
  const latest = useMemo(() => parseLater(source), [source]);
  const settled = useDeferredValue(latest);
  const result = settled.parsed();
  const latestNode = () => {
    const now = latest.parsed();
    return now.ok ? now.node : null;
  };
  const showProblem = () => {
    const now = latest.parsed();
    if (!now.ok) showInText(input.current!, now.problem.offset, now.problem.found.length);
  };

  return (
    <main className={css.tool}>
      <TextPane label={t.input} placeholder={t.placeholder} value={source} onChange={setSource} file={initialFile} inputRef={input} />
      <section className={css.result} aria-live="polite">
        {result.ok ? (
          <Result node={result.node} duplicateKeys={result.duplicateKeys} latest={latestNode} />
        ) : result.problem.code === 'empty' ? (
          <p className={css.empty}>{t.empty}</p>
        ) : (
          <div className={css.problem}>
            <p className="error">{t.problems[result.problem.code](result.problem.found)}</p>
            <p>{t.where(result.problem.line, result.problem.column)}</p>
            <Excerpt source={settled.source} problem={result.problem} />
            <button type="button" className="btn" onClick={showProblem}>{t.show}</button>
          </div>
        )}
      </section>
    </main>
  );
}

interface ResultProps {
  node: JsonNode;
  duplicateKeys: string[];
  /** What is in the box at this moment: `node`, unless the page still has to catch up, or null if it is no JSON any more. */
  latest: () => JsonNode | null;
}

function Result({ node, duplicateKeys, latest }: ResultProps) {
  const t = useMessages(messages);
  const [view, setView] = useState<View>('tree');
  const [selection, setSelection] = useState<Selection | null>(null);
  // A layout effect, so that the buttons for a row go in the same moment as the row, and nobody can press them after that.
  useLayoutEffect(() => setSelection(null), [node]);
  const indent = view === 'minified' ? '' : '  ';
  const shown = useMemo(() => (view === 'tree' ? null : printJson(node, indent)), [node, view, indent]);
  // The tree copies and downloads as formatted text, which is written out only when that is asked for.
  const text = () => {
    const now = latest();
    if (now === null) return null;
    return now === node && shown !== null ? shown : printJson(now, indent);
  };
  // If it is no JSON any more, nothing is saved. What is wrong with it, the page says as soon as it has caught up.
  const download = () => {
    const now = text();
    if (now !== null) downloadBytes(new TextEncoder().encode(now), 'data.json', 'application/json');
  };

  return (
    <>
      <div className={css.bar}>
        <div className={css.group}>
          {(['tree', 'formatted', 'minified'] as const).map((value) => (
            <button key={value} type="button" className="btn" aria-pressed={view === value} onClick={() => setView(value)}>{t[value]}</button>
          ))}
        </div>
        <div className={css.group}>
          <CopyButton text={text} />
          <button type="button" className="btn" onClick={download}>{t.download}</button>
        </div>
      </div>
      {duplicateKeys.length > 0 && <p className={`notice ${css.notice}`}>{t.duplicates(duplicateKeys.slice(0, 10).join(', '))}</p>}
      {view === 'tree' ? (
        <>
          {selection && (
            <div className={css.selection}>
              <code>{selection.path || t.root}</code>
              {/* With a change in the text the selection goes, also while the page does not show that yet. */}
              {selection.path && (
                <CopyButton key={`path ${selection.path}`} label={t.copyPath} text={() => (latest() === node ? selection.path : null)} />
              )}
              <CopyButton
                key={`value ${selection.path}`} label={t.copyValue}
                text={() => {
                  if (latest() !== node) return null;
                  return selection.node.kind === 'string' ? selection.node.value : printJson(selection.node, '  ');
                }}
              />
            </div>
          )}
          <ul className={css.tree}>
            <Tree node={node} path="" depth={0} selected={selection?.path ?? null} onSelect={setSelection} />
          </ul>
        </>
      ) : (
        <pre className={css.text} data-wrap={view === 'minified' || undefined} tabIndex={0}>{shown}</pre>
      )}
      <p className={css.valid}>{t.valid}</p>
    </>
  );
}

/** The broken line with the exact spot marked, cut short when the line is long. */
function Excerpt({ source, problem: { offset, found } }: { source: string; problem: Problem }) {
  const before = source.slice(source.lastIndexOf('\n', offset - 1) + 1, offset);
  const after = source.slice(offset + found.length).split('\n', 1)[0]!;
  // The cut can go through the middle of an emoji, and half of one is not a character.
  const whole = (text: string) => text.replace(/\p{Surrogate}/gu, '');
  return (
    <pre className={css.excerpt}>
      {before.length > 40 && '…'}{whole(before.slice(-40))}<mark>{found.trim() || ' '}</mark>
      {whole(after.slice(0, 40))}{after.length > 40 && '…'}
    </pre>
  );
}
