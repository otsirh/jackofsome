import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseSync, Visitor, type ESTree } from 'vite';
import { expect, test } from 'vitest';

/**
 * What can come of a piece of code. In a list there may be `texts` that touch each other, and what `pieces()` hands out
 * always has something between them. Whatever cannot be told is a text.
 */
type Kind = 'nothing' | 'element' | 'text' | 'pieces' | 'texts';
type Does = ESTree.Function | ESTree.ArrowFunctionExpression;

const isWords = (kind: Kind) => kind !== 'nothing' && kind !== 'element';
/** A list can also be empty. */
const inList = (kinds: Kind[]): Kind[] => ['nothing', ...kinds.map((kind) => (isWords(kind) ? 'texts' : kind))];

/** Names every text in the code that React would lose hold of on a translated page: README, "Pages that the browser translates". */
function torn(file: string, code: string): string[] {
  const { program, errors } = parseSync(file, code);
  if (errors.length > 0) throw new Error(`${file}: ${errors[0]!.message}`);
  const written = ({ start, end }: ESTree.Span) => code.slice(start, end);

  /** All that a name stands for anywhere in the file. */
  const names = new Map<string, ((seen: string[]) => Kind[])[]>();
  const add = (name: string, is: (seen: string[]) => Kind[]) => names.set(name, [...(names.get(name) ?? []), is]);
  /** Whether the type of what a component is given says that it is made of elements. */
  const given = new Map<string, boolean>();
  const ofGiven = (name: string): Kind[] => (given.get(name) ? ['nothing', 'element'] : ['text']);
  const returned = new Map<ESTree.Node, (ESTree.Node | null)[]>();

  const kindsOf = (node: ESTree.Node | null | undefined, seen: string[] = []): Kind[] => {
    if (!node) return ['nothing'];
    if (returned.has(node)) return returned.get(node)!.flatMap((one) => kindsOf(one, seen));
    switch (node.type) {
      case 'JSXElement': case 'JSXFragment': return ['element'];
      case 'JSXEmptyExpression': return ['nothing'];
      // Spaces at which a line ends do not come onto the page.
      case 'JSXText': return [/^[ \t\r]*\n[ \t\r\n]*$/.test(node.value) ? 'nothing' : 'text'];
      case 'Literal': return [['', true, false, null].includes(node.value as string) ? 'nothing' : 'text'];
      case 'JSXExpressionContainer': case 'ParenthesizedExpression': case 'ChainExpression': case 'TSNonNullExpression': case 'TSAsExpression':
        return kindsOf(node.expression, seen);
      case 'ConditionalExpression': return [...kindsOf(node.consequent, seen), ...kindsOf(node.alternate, seen)];
      case 'LogicalExpression': return [...(node.operator === '&&' ? ['nothing' as const] : kindsOf(node.left, seen)), ...kindsOf(node.right, seen)];
      case 'ArrayExpression': return inList(node.elements.flatMap((one) => kindsOf(one, seen)));
      case 'MemberExpression': return ofGiven(written(node.property));
      case 'Identifier':
        if (node.name === 'undefined') return ['nothing'];
        // What calls itself has no end.
        if (seen.includes(node.name)) return [];
        return names.get(node.name)?.flatMap((is) => is([...seen, node.name])) ?? ['text'];
      case 'CallExpression': {
        const [callee, [first, second]] = [written(node.callee), node.arguments];
        if (callee === 'pieces') return ['pieces'];
        if (/\.(?:map|flatMap)$/.test(callee)) return inList(kindsOf(first, seen));
        if (callee === 'Array.from' && second) return inList(kindsOf(second, seen));
        return kindsOf(node.callee, seen);
      }
      default: return ['text'];
    }
  };

  /** The names that a function gives to what it gets, and those of the parts that something is taken apart into. */
  const bind = (pattern: ESTree.Node | null): void => {
    if (pattern?.type === 'Identifier') add(pattern.name, () => ['text']);
    if (pattern?.type === 'AssignmentPattern') bind(pattern.left);
    if (pattern?.type === 'RestElement') bind(pattern.argument);
    if (pattern?.type === 'ArrayPattern') pattern.elements.forEach(bind);
    if (pattern?.type !== 'ObjectPattern') return;
    for (const part of pattern.properties) {
      if (part.type === 'Property' && part.value.type === 'Identifier') add(part.value.name, () => ofGiven(written(part.key)));
      else bind(part.type === 'Property' ? part.value : part);
    }
  };

  const components: [name: string, node: ESTree.Node | null][] = [];
  const around: Does[] = [];
  const enter = (node: Does) => {
    around.push(node);
    returned.set(node, node.body?.type === 'BlockStatement' ? [] : [node.body]);
    for (const param of node.params) bind(param);
    if (node.type !== 'FunctionDeclaration') return;
    add(node.id!.name, (seen) => kindsOf(node, seen));
    components.push([node.id!.name, node]);
  };
  const leave = () => void around.pop();
  new Visitor({
    FunctionDeclaration: enter, FunctionExpression: enter, ArrowFunctionExpression: enter,
    'FunctionDeclaration:exit': leave, 'FunctionExpression:exit': leave, 'ArrowFunctionExpression:exit': leave,
    ReturnStatement: ({ argument }) => void returned.get(around.at(-1)!)!.push(argument),
    MethodDefinition: ({ key, value }) => void (written(key) === 'render' && components.push(['Its render()', value])),
    VariableDeclarator({ id, init }) {
      if (id.type !== 'Identifier') return bind(id);
      if (init) add(id.name, (seen) => kindsOf(init, seen));
      components.push([id.name, init?.type === 'CallExpression' ? init.arguments[0] ?? null : init]);
    },
    AssignmentExpression: ({ left, right }) => void (left.type === 'Identifier' && add(left.name, (seen) => kindsOf(right, seen))),
    TSPropertySignature({ key, typeAnnotation }) {
      const isElements = typeAnnotation !== null && /^:\s*(?:\(.*\)\s*=>\s*)?Elements$/s.test(written(typeAnnotation));
      given.set(written(key), isElements && given.get(written(key)) !== false);
    },
  }).visit(program);

  // A component stands beside what is around it, and nobody sees there that it is nothing but a text.
  const found = components
    .filter(([name, node]) => /^[A-Z]/.test(name) && node && returned.has(node) && kindsOf(node).some(isWords))
    .map(([name]) => `${file}: ${name} is a text`);
  const judge = (tag: string, children: ESTree.JSXChild[], isKept: boolean) => {
    const all = children.map((child) => ({ child, kinds: kindsOf(child) })).filter(({ kinds }) => kinds.some((kind) => kind !== 'nothing'));
    let isAfterWords = false;
    for (const { child, kinds } of all) {
      const hasWords = kinds.some(isWords);
      const isTorn = isKept ? isAfterWords || kinds.includes('texts') : all.length > 1 || kinds.includes('pieces') || kinds.includes('texts');
      if (hasWords && (isTorn || tag === '<>')) found.push(`${file}: ${tag} ${written(child).trim().split('\n', 1)[0] || 'a space'}`);
      isAfterWords = hasWords || (isAfterWords && kinds.includes('nothing'));
    }
  };
  /** The elements around a place of which nothing is to be translated. In there only texts that touch each other are torn. */
  const kept: ESTree.JSXElement[] = [];
  new Visitor({
    JSXElement(node) {
      if (node.openingElement.attributes.some((one) => written(one) === 'translate="no"')) kept.push(node);
      judge(`<${written(node.openingElement.name)}>`, node.children, kept.length > 0);
    },
    'JSXElement:exit': (node) => void (kept.at(-1) === node && kept.pop()),
    JSXFragment: ({ children }) => judge('<>', children, kept.length > 0),
  }).visit(program);
  return found;
}

test.each([
  '<p>{t.total} <b>{size}</b></p>',
  '<p><b />{open && t.hint}</p>',
  '<p>Total: {size}</p>',
  '<p><b /> <i /></p>',
  '<p>{names.map((name) => name)}</p>',
  '<p>{names.map((name) => <b key={name} />)}{names.join()}</p>',
  '<p>{pieces(text)}</p>',
  '<p><>{t.total}</></p>',
  'const Total = () => size ? formatBytes(size) : null;',
  'const Total = memo(({ size }: Props) => size);',
  'class Total extends Component { render() { return this.props.size; } }',
  'function Row({ label }: { label: string }) { return <li><b />{label}</li>; }',
  'function Row({ label }: { label: ReactNode }) { return <li><b />{label}</li>; }',
  'function Row({ label }: { label: Elements }) { const Name = ({ label }: { label: string }) => <b>{label}</b>; return <li><Name />{label}</li>; }',
  'function Row() { let body; if (long) body = <b />; else body = text; return <li><b />{body}</li>; }',
  'function Row() { const { said } = useSaid(); return <li><b />{said}</li>; }',
  '<pre translate="no">{before}{after}</pre>',
  '<pre translate="no">{before}{open && <b />}{after}</pre>',
  '<pre translate="no">{lines.map((line) => pieces(line))}</pre>',
])('named: %s', (code) => expect(torn('Tool.tsx', code)).not.toEqual([]));

test.each([
  '<p>{t.total}</p>',
  '<p>{size === null ? t.none : `${t.total} ${size}`}</p>',
  '<p>{open ? t.hint : <b />}</p>',
  '<p>\n  <b>{t.total}</b>\n  <span>{size}</span>\n</p>',
  '<p>{/* Why. */}{open && <b />}{names.map((name) => <i key={name}>{name}</i>)}</p>',
  '<p><>{open && <b />}<i /></></p>',
  'const Total = () => size ? <b>{size}</b> : null;',
  'function Row({ children }: { children?: Elements }) { return <li><b />{children}</li>; }',
  'class Row extends Component<{ top?: (close: () => void) => Elements }> { render() { return <li>{this.props.top?.(close)}<b /></li>; } }',
  'function Row() { let body; if (long) body = <b />; else body = <i />; return <li><b />{body}</li>; }',
  'function Row() { const mark = () => { if (!open) return null; return <b />; }; return <li><b />{mark()}</li>; }',
  '<pre translate="no">{before}<b />{after}</pre>',
  '<pre translate="no">{pieces(text)}</pre>',
])('not named: %s', (code) => expect(torn('Tool.tsx', code)).toEqual([]));

const root = resolve(import.meta.dirname, '../../..');
const sources = globSync('{apps,packages,tools}/*/src/**/*.tsx', { cwd: root }).sort().map((file) => ({ file, code: readFileSync(resolve(root, file), 'utf8') }));

test('no text stands beside anything else, or React would lose hold of it on a page that the browser translates', () => {
  expect(sources.flatMap(({ file, code }) => torn(file, code))).toEqual([
    // An element, handed out by `useSaid()`.
    'tools/annotate/src/Annotator.tsx: <Notices> {said}',
    // Between two parts that are the same stands one that has changed, because `toLine()` makes one of neighbors that are alike.
    'tools/diff/src/DiffTool.tsx: <span> {line.parts.map((part, index) => (',
    'tools/pdf-sign/src/editor/Editor.tsx: <Notices> {said}',
  ]);
});

test('no field for words says that it is one, or Safari would translate what stands in it', () => {
  const fields = sources.flatMap(({ file, code }) => [...code.matchAll(/<input\b(?:(?!<[a-z/]).)*/gis)].map(([field]) => `${file}: ${field}`));
  expect(fields.length).toBeGreaterThan(10);
  // A number has no words in it.
  expect(fields.filter((field) => /\btype=(?:"text"|\{[^}]*'text')/.test(field) && !/\binputMode="(?:numeric|decimal)"/.test(field))).toEqual([]);
});
