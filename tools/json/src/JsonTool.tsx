import {
  awaiting, breathe, CopyButton, DownloadButton, downloadBlob, emptyBox, finishedFile, HALF, hasUnsavedText, keep, kindOf, kitMessages,
  lookOf, rewritten, savedElsewhere, Sentence, setApart, showing, showInText, TextPane, useMessages, useNameOf, usePrinting, useUpToDate,
  writingOf,
  type TextBox, type ToolProps, type Way,
} from '@jackofsome/kit';
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { beginning } from './beginning.ts';
import { fileName } from './fileName.ts';
import { inOrder } from './inOrder.tsx';
import css from './json.module.css';
import { messages } from './messages.ts';
import { inList } from './names.ts';
import { MOST_TEXT } from './paper.ts';
import { ordinarySpaces, parseLater, printed, printJson, type JsonNode, type Later, type Problem } from './parse.ts';
import { replaceInText } from './replaceInText.ts';
import { SelectedRow } from './SelectedRow.tsx';
import { select, type Selection } from './selection.ts';
import { Tree } from './Tree.tsx';

export { messages };

type View = 'tree' | 'formatted' | 'minified';

const useKept = keep({ box: emptyBox, view: 'tree' as View }, ({ box }) => hasUnsavedText(box));

export default function JsonTool({ initialFile }: ToolProps) {
  const t = useMessages(messages);
  const kit = useMessages(kitMessages);
  const [{ box, view }, change] = useKept();
  const source = box.text;
  const input = useRef<HTMLTextAreaElement>(null);
  const setBox = (step: (box: TextBox) => TextBox) => change((kept) => ({ ...kept, box: step(kept.box) }));
  useEffect(() => {
    if (initialFile) setBox((box) => awaiting(box, initialFile));
  }, [initialFile]);

  // Typing does not wait for a large text to be parsed and shown. Until then the page shows the text from before, and the
  // buttons beside it can be pressed. What they do goes by `latest`, the text in the box.
  const latest = useMemo(() => parseLater(source), [source]);
  const settled = useDeferredValue(latest);
  const result = useIsRead(settled) ? settled.parsed() : null;
  const latestNode = () => {
    const now = latest.parsed();
    return now.ok ? now.node : null;
  };
  // A file has it before its text, and what was pasted can have it as its first character.
  const writing = box.from && writingOf(box.from);
  const hasMark = writing?.hasMark || settled.source.startsWith('\ufeff');
  // The tree is downloaded in lines, as it is under "Formatted".
  const isUpToDate = useUpToDate({ source, view }, (one, other) => one.source === other.source && (one.view === 'minified') === (other.view === 'minified'));
  const showProblem = () => {
    const now = latest.parsed();
    if (now.ok) return;
    const { offset, found } = now.problem;
    // Of a large text the box has another part, as a rule.
    if (box.part) flushSync(() => setBox((box) => showing(box, offset)));
    showInText(input.current!, offset - (showing(box, offset).part?.start ?? 0), found.length);
  };
  const makeOrdinary = () => {
    const spaces = ordinarySpaces(latest.source);
    if (!spaces) return;
    const { start, end, text } = spaces;
    if (box.part) setBox((box) => (box.text === source ? rewritten(box, source.slice(0, start) + text + source.slice(end)) : box));
    else replaceInText(input.current!, spaces);
  };

  return (
    <main className={css.tool}>
      <TextPane label={t.input} placeholder={t.placeholder} box={box} onChange={setBox} inputRef={input} />
      <section className={css.result} aria-live="polite">
        {!result ? (
          <p className={css.empty}>{kit.opening}</p>
        ) : result.ok ? (
          <Result
            node={result.node} duplicateKeys={result.duplicateKeys} hasMark={hasMark} encoding={writing?.encoding} latest={latestNode} isUpToDate={isUpToDate}
            from={box.from} view={view}
            onView={(view) => change((kept) => ({ ...kept, view }))} onSaved={() => setBox((box) => savedElsewhere(box, source))}
          />
        ) : result.problem.code === 'empty' ? (
          <p className={css.empty}>{t.empty}</p>
        ) : (
          <div className={css.problem} data-no-file>
            <p className="error"><Said problem={result.problem} /></p>
            {result.problem.code !== 'no-room' && (
              <>
                <p>{t.where(result.problem.line, result.problem.column)}</p>
                <Excerpt source={settled.source} problem={result.problem} />
                <div className={css.group}>
                  {result.problem.code === 'odd-space' && <button type="button" className="btn" onClick={makeOrdinary}>{t.ordinarySpaces}</button>}
                  <button type="button" className="btn" onClick={showProblem}>{t.show}</button>
                </div>
              </>
            )}
          </div>
        )}
      </section>
    </main>
  );
}

/** Whether a text has been read, so that it takes no time to ask what is in it. A large one is read meanwhile, and the page goes on. */
function useIsRead(text: Later): boolean {
  // Only so that the page is drawn again. The text itself would stay in memory after "Clear" as well.
  const [, setTimes] = useState(0);
  useEffect(() => {
    if (text.isRead()) return;
    let isWanted = true;
    void text.read(() => isWanted).then(() => isWanted && setTimes((times) => times + 1));
    return () => {
      isWanted = false;
    };
  }, [text]);
  return text.isRead();
}

interface ResultProps {
  node: JsonNode;
  duplicateKeys: string[];
  /** Whether it starts with a byte order mark. Whoever reads JSON may pass over one, as it is done here, but many programs do not. */
  hasMark: boolean;
  /** What the file was read as. Other programs expect UTF-8, which RFC 8259 asks for, and so nothing tells them of another one. */
  encoding?: string;
  /** What is in the box at this moment: `node`, unless the page still has to catch up, or null if it is no JSON any more. */
  latest: () => JsonNode | null;
  /** Whether a file that is made now would still be the same, see `downloadBlob()`. */
  isUpToDate: () => boolean;
  /** The file that it was read from. */
  from?: File;
  view: View;
  onView: (view: View) => void;
  /** All that `latest` gave at the press of a button is somewhere else now. */
  onSaved: () => void;
}

/**
 * What a large file is known by, so that whoever presses twice gets it once: the same object for as long as the file would be the
 * same. The second press comes while the first file is still being made.
 */
function knownBy(node: JsonNode, indent: string): object {
  const ways = known.get(node) ?? {};
  known.set(node, ways);
  return (ways[indent] ??= {});
}
const known = new WeakMap<JsonNode, Record<string, object>>();

function Result({ node, duplicateKeys, hasMark, encoding = 'UTF-8', latest, isUpToDate, from, view, onView, onSaved }: ResultProps) {
  const t = useMessages(messages);
  const [selection, setSelection] = useState<Selection | null>(null);
  // A layout effect, so that the buttons for a row go in the same moment as the row, and nobody can press them after that.
  useLayoutEffect(() => setSelection(null), [node]);
  const indent = view === 'minified' ? '' : '  ';
  // All of the text, which takes a while to write out if it is large, and so only when it is asked for. The tree gives formatted text.
  const text = () => {
    const now = latest();
    return now && printJson(now, indent);
  };
  // If it is no JSON any more, nothing is saved. What is wrong with it, the page says as soon as it has caught up.
  const download = async (way: Way) => {
    const now = latest();
    if (!now) return;
    const parts: Uint8Array[] = [];
    let madeFrom: unknown;
    for (const piece of printed(now, indent)) {
      // The first one at once. Whoever downloads a small text notices nothing of all this.
      if (parts.length > 0) await breathe();
      parts.push(new TextEncoder().encode(piece));
      // All of a large text would stay in memory for a minute.
      madeFrom = parts.length === 1 ? piece : knownBy(now, indent);
    }
    const file = await finishedFile(parts, 'application/json');
    if (file) void downloadBlob(file, fileName(from), madeFrom, isUpToDate, way).then((isTaken) => isTaken && onSaved());
  };

  // A screen reader reads out what comes new into the result: what is wrong with the text, or that it is valid. Not so all that is
  // in it. That would take minutes, and the news would come last.
  return (
    <>
      <div className={css.bar} aria-live="off">
        <div className={css.group}>
          {(['tree', 'formatted', 'minified'] as const).map((value) => (
            <button key={value} type="button" className="btn" aria-pressed={view === value} onClick={() => onView(value)}>{t[value]}</button>
          ))}
        </div>
        <div className={css.group}>
          <CopyButton text={text} onCopied={onSaved} />
          <DownloadButton fileType="application/json" className="btn" off={false} onClick={(way) => void download(way)}><span>{t.download}</span></DownloadButton>
        </div>
      </div>
      {duplicateKeys.length > 0 && <p className={`notice ${css.notice}`}><Sentence>{t.duplicates(inList(duplicateKeys))}</Sentence></p>}
      {encoding !== 'UTF-8' ? <p className={`notice ${css.notice}`}><Sentence>{t.encoding(setApart(encoding))}</Sentence></p>
        : hasMark && <p className={`notice ${css.notice}`}>{t.mark}</p>}
      {view === 'tree' ? (
        <>
          <SelectedRow selection={selection} isCurrent={() => latest() === node} onSaved={onSaved} />
          <ul className={css.tree} aria-live="off">
            <Tree node={node} depth={0} selected={selection?.node} onSelect={(way) => setSelection(select(node, way))} />
          </ul>
        </>
      ) : (
        <TextView key={view} node={node} indent={indent} />
      )}
      <p className={css.valid}>{t.valid}</p>
    </>
  );
}

/** So many characters are shown at first, and as many more at each press. All of a large text at once would freeze the page. */
const PAGE = 50_000;

/** The text that is copied and downloaded, or its beginning. */
function TextView({ node, indent }: { node: JsonNode; indent: string }) {
  const t = useMessages(messages);
  const [length, setLength] = useState(PAGE);
  const printing = usePrinting();
  const room = printing ? Math.max(length, MOST_TEXT) : length;
  const [shown, isAll] = useMemo(() => {
    // One character more than there is room for tells whether this is all.
    const text = printJson(node, indent, room + 1);
    const start = beginning(text, room);
    return [inOrder(start), start === text] as const;
  }, [node, indent, room]);
  return (
    <>
      <pre className={css.text} data-wrap={indent === '' || undefined} tabIndex={0} aria-live="off" translate="no">{shown}</pre>
      {!isAll && (
        <div className={`notice ${css.rest}`}>
          <p>{t.beginning}</p>
          <button type="button" className="btn" onClick={() => setLength(length + PAGE)}>{t.moreText}</button>
        </div>
      )}
    </>
  );
}

/** What is wrong. A character that cannot be seen, or that only looks right, is called by its name. */
function Said({ problem: { code, found, needed = '' } }: { problem: Problem }) {
  const t = useMessages(messages);
  const kit = useMessages(kitMessages);
  const nameOf = useNameOf();
  const name = () => nameOf(found, kindOf(found, needed) ?? 'other');
  const said = () => {
    switch (code) {
      case 'odd-space': case 'unseen': return t.problems[code](name());
      case 'no-room': return kit.fileFailures.noRoom;
      case 'look-alike': return t.problems[code](setApart(found), setApart(needed), name());
      default: return t.problems[code](setApart(found));
    }
  };
  return <Sentence>{said()}</Sentence>;
}

/** The broken line with the exact spot marked, cut short when the line is long. */
function Excerpt({ source, problem: { offset, found } }: { source: string; problem: Problem }) {
  const before = source.slice(source.lastIndexOf('\n', offset - 1) + 1, offset);
  const after = source.slice(offset + found.length).split('\n', 1)[0]!;
  // The cut can go through the middle of an emoji, and half of one is not a character.
  const whole = (text: string) => text.replace(new RegExp(HALF, 'gu'), '');
  const start = (before.length > 40 ? '…' : '') + whole(before.slice(-40));
  const spot = lookOf(found).trim() ? found : ' ';
  const end = whole(after.slice(0, 40)) + (after.length > 40 ? '…' : '');
  const draw = (part: string, from: number) => {
    const at = start.length - from;
    return at < 0 || at >= part.length ? part : [part.slice(0, at), <mark key="">{part.slice(at, at + spot.length)}</mark>, part.slice(at + spot.length)];
  };
  return <pre className={css.excerpt} translate="no">{inOrder(start + spot + end, draw)}</pre>;
}
