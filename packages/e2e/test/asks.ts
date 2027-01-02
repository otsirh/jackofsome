import { sep } from 'node:path';
import * as ts from 'typescript/ast';
import { API, isClassOrInterfaceType, isIntersectionType, isTypeReference, isUnionType, type Symbol, type Type } from 'typescript/sync';
import { read, ROOT } from '../../kit/test/code.ts';

/** Something that the code asks of a browser. */
export interface Ask {
  /** The file and the line. */
  at: string;
  kind: 'global' | 'member' | 'element' | 'attribute' | 'style' | 'selector' | 'rule';
  /** Whose it is, the nearest first: of a member the interface and all those that this one is made from, of an attribute the element. */
  of: string[];
  name: string;
  /** What it is given, as far as that stands right there: the names of options, and words such as the name of an event. */
  words: string[];
  /** Something is made of it with `new`. */
  isMade?: boolean;
}

/** What a name stands for that is there without an import. */
const GLOBALS = [ts.SyntaxKind.VariableDeclaration, ts.SyntaxKind.FunctionDeclaration, ts.SyntaxKind.ModuleDeclaration];

const isText = (node: ts.Node) => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);

function wordsIn(node: ts.Node | undefined): string[] {
  if (!node) return [];
  if (isText(node)) return [node.text];
  if (ts.isConditionalExpression(node)) return [node.whenTrue, node.whenFalse].flatMap(wordsIn);
  if (ts.isBinaryExpression(node)) return [node.left, node.right].flatMap(wordsIn);
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(wordsIn);
  if (ts.isJsxExpression(node)) return wordsIn(node.expression);
  if (!ts.isObjectLiteralExpression(node)) return [];
  return node.properties.flatMap((one) => {
    const name = ts.isSpreadAssignment(one) ? undefined : one.name;
    return [...(name && (ts.isIdentifier(name) || isText(name)) ? [name.text] : []), ...(ts.isPropertyAssignment(one) ? wordsIn(one.initializer) : [])];
  });
}

/** What something is called or made with, or what it is set to. */
function givenTo(node: ts.Node): Pick<Ask, 'words' | 'isMade'> {
  const { parent } = node;
  if (ts.isNewExpression(parent) && parent.expression === node) return { words: (parent.arguments ?? []).flatMap(wordsIn), isMade: true };
  if (ts.isCallExpression(parent) && parent.expression === node) return { words: parent.arguments.flatMap(wordsIn) };
  if (ts.isBinaryExpression(parent) && parent.left === node) return { words: wordsIn(parent.right) };
  return { words: [] };
}

/** `borderRadius` is `border-radius` in a style. */
const withDashes = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`).replace(/^(webkit|moz)-/, '-$1-');

/**
 * All that these files ask of a browser. The compiler knows whose everything is: what its own libraries declare belongs to the
 * browser or to the language. What the code only looks for, as with `'lang' in context`, is not among it. And options are seen
 * only where they stand in the call itself.
 */
export function asksOf(files: string[]): Ask[] {
  const root = ROOT.replaceAll(sep, '/');
  const api = new API({ cwd: root });
  const { program, checker } = api.createSnapshot({ openProjects: [`${root}/tsconfig.json`] }).getProjects()[0]!;
  const asks: Ask[] = [];
  /** One question for each thing would take many times as long as one for all. */
  const globals: [node: ts.Node, ask: Ask][] = [];
  const members: [holder: ts.Node, ask: Ask][] = [];

  for (const file of files) {
    const source = program.getSourceFile(`${root}/${file}`)!;
    const starts = [...source.text.matchAll(/^/gm)].map(({ index }) => index);
    const asked = (node: ts.Node, kind: Ask['kind'], name: string, more?: Partial<Ask>): Ask => {
      const start = node.getStart(source);
      return { at: `${file}:${starts.findLastIndex((at) => at <= start) + 1}`, kind, of: [], name, words: [], ...more };
    };
    const walk = (node: ts.Node): void => {
      // By the time the code runs there are no types.
      if ((ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return;
      if (ts.isPropertyAccessExpression(node)) {
        members.push([node.expression, asked(node.name, 'member', node.name.text, { of: nameOf(node.expression), ...givenTo(node) })]);
      } else if (ts.isElementAccessExpression(node) && isText(node.argumentExpression)) {
        members.push([node.expression, asked(node.argumentExpression, 'member', node.argumentExpression.text, givenTo(node))]);
      } else if (ts.isObjectBindingPattern(node)) {
        for (const { propertyName, name, dotDotDotToken } of node.elements) {
          const key = propertyName ?? name;
          if (key && !dotDotDotToken && (ts.isIdentifier(key) || isText(key))) members.push([node, asked(key, 'member', key.text)]);
        }
      } else if (ts.isIdentifier(node)) {
        globals.push([node, asked(node, 'global', node.text, givenTo(node))]);
      } else if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && ts.isIdentifier(node.tagName) && /^[a-z]/.test(node.tagName.text)) {
        const of = [node.tagName.text];
        asks.push(asked(node, 'element', node.tagName.text));
        for (const attribute of node.attributes.properties) {
          if (!ts.isJsxAttribute(attribute) || !ts.isIdentifier(attribute.name)) continue;
          const { initializer, name: { text: name } } = attribute;
          // The first two are for React, and the third for a screen reader.
          if (name === 'key' || name === 'ref' || name === 'role') continue;
          const style = name === 'style' && initializer && ts.isJsxExpression(initializer) ? initializer.expression : undefined;
          if (!style) asks.push(asked(attribute, 'attribute', name, { of, words: wordsIn(initializer) }));
          else if (ts.isObjectLiteralExpression(style)) {
            for (const one of style.properties) {
              if (ts.isPropertyAssignment(one) && ts.isIdentifier(one.name)) asks.push(asked(one, 'style', withDashes(one.name.text), { words: wordsIn(one.initializer) }));
            }
          }
        }
      }
      node.forEachChild(walk);
    };
    walk(source);
  }

  const theirsIn = (symbol: Symbol | undefined) => (symbol?.declarations ?? []).filter(({ path }) => /\/lib\.[^/]*\.d\.ts$/.test(path));
  const isTheirs = (symbol: Symbol | undefined) => theirsIn(symbol).length > 0;
  const symbols = checker.getSymbolAtLocation(globals.map(([node]) => node));
  globals.forEach(([, ask], index) => {
    if (!symbols[index]?.getParent() && theirsIn(symbols[index]).some(({ kind }) => GLOBALS.includes(kind))) asks.push(ask);
  });

  /** An element or a string can be one of several. What a type parameter stands for, or a plain string, has the members of an interface. */
  const partsOf = (type: Type): Type[] => {
    const whole = checker.getApparentType(type);
    return isUnionType(whole) || isIntersectionType(whole) ? whole.getTypes().flatMap(partsOf) : [whole];
  };
  const madeFrom = remembered((type: Type): string[] => {
    const symbol = type.getSymbol();
    const bases = isClassOrInterfaceType(type) ? checker.getBaseTypes(type) : isTypeReference(type) ? checker.getBaseTypes(type.getTarget()) : [];
    return [...(isTheirs(symbol) ? [symbol!.name] : []), ...bases.flatMap(madeFrom)];
  });
  const owners = new Map<string, string[][]>();
  const ownersOf = (type: Type, name: string): string[][] => {
    const key = `${type.id} ${name}`;
    if (!owners.has(key)) {
      owners.set(key, partsOf(type).flatMap((part) => {
        const member = checker.getPropertyOfType(part, name);
        // `Partial<TextMetrics>` has members of its own, which come from those of `TextMetrics`.
        const theirs = (member ? checker.getRootSymbols(member) : []).filter(isTheirs);
        return theirs.map((root) => [...madeFrom(part), root.getParent()?.name ?? 'globalThis']);
      }));
    }
    return owners.get(key)!;
  };
  const types = checker.getTypeAtLocation(members.map(([holder]) => holder));
  members.forEach(([, ask], index) => {
    for (const names of ownersOf(types[index]!, ask.name)) asks.push({ ...ask, of: [...new Set([...ask.of, ...names])] });
  });
  api.close();
  return asks;
}

/** A static member belongs to what stands before the point. Its type is that of something that can be made. */
const nameOf = (node: ts.Node): string[] => (ts.isIdentifier(node) && /^[A-Z]/.test(node.text) ? [node.text] : []);

function remembered<Answer>(answer: (type: Type) => Answer): (type: Type) => Answer {
  const answers = new Map<number, Answer>();
  return (type) => {
    if (!answers.has(type.id)) answers.set(type.id, answer(type));
    return answers.get(type.id)!;
  };
}

/** All that a style asks of a browser. */
export function asksOfStyle(file: string, css = read(file)): Ask[] {
  const asks: Ask[] = [];
  // Whatever can have a brace or a semicolon in it goes, and so does `:global`, which is for the build. Every line stays where it is.
  const plain = css.replace(/\/\*[^]*?\*\/|"[^"\n]*"|'[^'\n]*'|url\([^)]*\)|:global\b/g, (left) => left.replace(/[^\n]/g, ' '));
  for (const { 1: text, 2: end, index } of plain.matchAll(/([^{};]+)([{};])/g)) {
    const at = `${file}:${plain.slice(0, index + text!.search(/\S|$/)).split('\n').length}`;
    const ask = (kind: Ask['kind'], name: string, words: string[] = []) => asks.push({ at, kind, of: [], name, words });
    const [, rule, asked = ''] = /^\s*@([\w-]+)(.*)/s.exec(text!) ?? [];
    if (rule) ask('rule', rule, [...asked.matchAll(/\(\s*([\w-]+)/g)].map(([, feature]) => feature!));
    else if (end === '{') for (const [, , name] of text!.matchAll(/(::?)([\w-]+\(?)/g)) ask('selector', name!);
    else {
      const [, name, value = ''] = /^\s*([\w-]+)\s*:(.*)/s.exec(text!) ?? [];
      if (name) ask('style', name, value.match(/(?<![\w#.%-])-?[a-z][\w-]*\(?/gi) ?? []);
    }
  }
  return asks;
}
