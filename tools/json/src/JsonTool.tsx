import { CopyButton, downloadBytes, TextPane, useMessages, type ToolProps } from '@jackofsome/kit';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import css from './json.module.css';
import { messages } from './messages.ts';
import { parseJson, printJson, type JsonNode, type Problem } from './parse.ts';
import { Tree, type Selection } from './Tree.tsx';

type View = 'tree' | 'formatted' | 'minified';

export default function JsonTool({ initialFile }: ToolProps) {
  const t = useMessages(messages);
  const [source, setSource] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);

  const settled = useDeferredValue(source);
  const result = useMemo(() => parseJson(settled), [settled]);

  const reveal = (problem: Problem) => {
    const element = input.current!;
    element.focus();
    element.setSelectionRange(problem.offset, problem.offset + Math.max(1, problem.found.length));
    const lineHeight = parseFloat(getComputedStyle(element).lineHeight);
    element.scrollTop = (problem.line - 1) * lineHeight - element.clientHeight / 2;
  };

  return (
    <main className={css.tool}>
      <TextPane label={t.input} placeholder={t.placeholder} value={source} onChange={setSource} file={initialFile} inputRef={input} />
      <section className={css.result} aria-live="polite">
        {result.ok ? (
          <Result node={result.node} duplicateKeys={result.duplicateKeys} />
        ) : result.problem.code === 'empty' ? (
          <p className={css.empty}>{t.empty}</p>
        ) : (
          <div className={css.problem}>
            <p className="error">{t.problems[result.problem.code](result.problem.found)}</p>
            <p>{t.where(result.problem.line, result.problem.column)}</p>
            <Excerpt source={settled} problem={result.problem} />
            <button type="button" className="btn" onClick={() => reveal(result.problem)}>{t.show}</button>
          </div>
        )}
      </section>
    </main>
  );
}

function Result({ node, duplicateKeys }: { node: JsonNode; duplicateKeys: string[] }) {
  const t = useMessages(messages);
  const [view, setView] = useState<View>('tree');
  const [selection, setSelection] = useState<Selection | null>(null);
  useEffect(() => setSelection(null), [node]);
  const indent = view === 'minified' ? '' : '  ';
  const shown = useMemo(() => (view === 'tree' ? null : printJson(node, indent)), [node, view, indent]);
  // The tree copies and downloads as formatted text, which is written out only when that is asked for.
  const text = () => shown ?? printJson(node, indent);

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
          <button type="button" className="btn" onClick={() => downloadBytes(new TextEncoder().encode(text()), 'data.json', 'application/json')}>{t.download}</button>
        </div>
      </div>
      {duplicateKeys.length > 0 && <p className={`notice ${css.notice}`}>{t.duplicates(duplicateKeys.slice(0, 10).join(', '))}</p>}
      {view === 'tree' ? (
        <>
          {selection && (
            <div className={css.selection}>
              <code>{selection.path || t.root}</code>
              {selection.path && <CopyButton key={`path ${selection.path}`} text={selection.path} label={t.copyPath} />}
              <CopyButton
                key={`value ${selection.path}`} label={t.copyValue}
                text={() => (selection.node.kind === 'string' ? selection.node.value : printJson(selection.node, '  '))}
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
function Excerpt({ source, problem }: { source: string; problem: Problem }) {
  const line = source.split('\n')[problem.line - 1] ?? '';
  const at = problem.column - 1;
  const from = Math.max(0, at - 40);
  const length = Math.max(1, problem.found.length);
  return (
    <pre className={css.excerpt}>
      {from > 0 && '…'}{line.slice(from, at)}<mark>{line.slice(at, at + length).trim() ? line.slice(at, at + length) : ' '}</mark>
      {line.slice(at + length, at + 40)}{line.length > at + 40 && '…'}
    </pre>
  );
}
