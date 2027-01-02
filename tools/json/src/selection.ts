import { childPath } from './names.ts';
import { JsonGroup, type JsonNode } from './parse.ts';

/** The row of the tree that somebody has clicked. */
export interface Selection {
  node: JsonNode;
  /** Which child of which child it is. No two rows have the same place, but they can have the same path, or none. */
  place: string;
  /** Null if none leads there. */
  path: string | null;
  /** The key that is to blame for that: it comes again further down in its object, and a path leads to the last one. */
  repeated?: string;
}

/** `way` says which child of all the JSON it is in, then which child of that one, and so on. */
export function select(root: JsonNode, way: number[]): Selection {
  let node = root;
  let path = '';
  let repeated: string | undefined;
  for (const index of way) {
    if (!(node instanceof JsonGroup)) break;
    const { name, value } = node.first(index + 1)[index]!;
    if (node.isRepeated(index)) repeated ??= String(name);
    path = childPath(path, name);
    node = value;
  }
  return { node, place: way.join(), path: repeated === undefined ? path : null, repeated };
}
