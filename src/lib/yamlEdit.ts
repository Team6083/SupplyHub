/*
 * Editing one record file of an external source (the YAML format of partbook-sync). Pure: no React, no I/O.
 *
 * Editing splices the text at the parser's node positions instead of writing the document out again, so comments, key
 * order, unknown fields and every untouched line stay byte for byte. Text is taken as written (the failsafe schema):
 * no scalar ever becomes a number. The editors of the record kinds read their result back and compare it.
 */
import { isAlias, isMap, isScalar, isSeq, parseDocument, visit, type Pair, type Scalar, type YAMLMap, type YAMLSeq } from 'yaml';

/**
 * Why a file cannot be edited: `syntax` is not valid YAML; `layout` uses something that is not edited here (anchors,
 * several documents, tags, a root that is not a block mapping); `field` holds a value of the wrong kind; `unsafe` is an
 * edit whose result would not read back as intended.
 */
export class FileError extends Error {
  constructor(readonly code: 'syntax' | 'layout' | 'field' | 'unsafe') {
    super(code);
    this.name = 'FileError';
  }
}

export type YamlMap = YAMLMap<Scalar, unknown>;
export type YamlPair = Pair<Scalar, unknown>;

const BOM = '\uFEFF';
const NULL_RE = /^(~|null|Null|NULL)?$/;
const BOOL_RE = /^(true|True|TRUE|false|False|FALSE)$/;
// Characters that only a double-quoted scalar can hold safely (some YAML readers break lines at the last three).
// eslint-disable-next-line no-control-regex
const SPECIAL_RE = /[\x00-\x1f\x7f-\x9f\u2028\u2029\uFEFF]/;

// ---------------------------------------------------------------------------------------------------------------------
// Reading

export function parse(text: string): YamlMap {
  const doc = parseDocument(text, { schema: 'failsafe' });
  if (doc.errors.length > 0) throw new FileError(doc.errors.some((e) => e.code === 'MULTIPLE_DOCS') ? 'layout' : 'syntax');
  const root = doc.contents;
  if (!isMap(root) || root.flow) throw new FileError('layout');
  visit(doc, {
    Node: (_, node) => {
      if (isAlias(node) || node.anchor || (node.tag && node.tag !== 'tag:yaml.org,2002:str')) throw new FileError('layout');
    },
    Pair: (_, pair) => {
      if (!isScalar(pair.key)) throw new FileError('layout');
    },
  });
  return root as YamlMap;
}

export const pairOf = (map: YAMLMap<unknown, unknown>, name: string) =>
  map.items.find((p) => (p.key as Scalar).value === name) as Pair<Scalar, unknown> | undefined;

export const isNull = (node: unknown) => node == null || (isScalar(node) && node.type === 'PLAIN' && NULL_RE.test(String(node.value)));

/** The text of a field, or null when it is left out or null. */
export function text(map: YAMLMap<unknown, unknown>, name: string): string | null {
  const value = pairOf(map, name)?.value;
  if (isNull(value)) return null;
  if (!isScalar(value)) throw new FileError('field');
  return String(value.value);
}

export function flag(map: YAMLMap<unknown, unknown>, name: string, fallback: boolean): boolean {
  const value = pairOf(map, name)?.value;
  if (isNull(value)) return fallback;
  if (!isScalar(value) || value.type !== 'PLAIN' || !BOOL_RE.test(String(value.value))) throw new FileError('field');
  return String(value.value).toLowerCase() === 'true';
}

// ---------------------------------------------------------------------------------------------------------------------
// Writing scalars

const doubleQuoted = (value: string) =>
  JSON.stringify(value).replace(/[\x7f-\x9f\u2028\u2029\uFEFF]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** Whether `value` reads back as the same text when written without quotes. */
function plainSafe(value: string, flow: boolean): boolean {
  if (value === '' || value.trim() !== value || SPECIAL_RE.test(value) || NULL_RE.test(value) || BOOL_RE.test(value)) return false;
  const doc = parseDocument(flow ? `[${value}]` : `k: ${value}`, { schema: 'failsafe' });
  if (doc.errors.length > 0 || doc.warnings.length > 0) return false;
  const root = doc.contents;
  const node = isSeq(root) && root.items.length === 1 ? root.items[0] : isMap(root) ? root.items[0]?.value : undefined;
  return isScalar(node) && node.type === 'PLAIN' && node.value === value && !node.comment && !doc.comment;
}

/** A one-line scalar, keeping the quoting of the value it replaces; `quoted` never writes one without quotes. */
export function inline(value: string, oldType: Scalar['type'], flow: boolean, quoted = false): string {
  if (oldType === 'QUOTE_SINGLE' && !SPECIAL_RE.test(value)) return `'${value.replace(/'/g, "''")}'`;
  if (!quoted && oldType !== 'QUOTE_DOUBLE' && plainSafe(value, flow)) return value;
  return doubleQuoted(value);
}

/** A literal block for a text of several lines, or undefined when a block would not keep it exactly. */
export function block(value: string, indent: string, eol: string): string | undefined {
  // eslint-disable-next-line no-control-regex
  if (!value.includes('\n') || /[\x00-\x09\x0b-\x1f\x7f-\x9f\u2028\u2029\uFEFF]/.test(value) || /^\s/.test(value) || value.endsWith('\n\n')) return undefined;
  const clip = value.endsWith('\n');
  const lines = (clip ? value.slice(0, -1) : value).split('\n');
  return [clip ? '|' : '|-', ...lines.map((l) => (l ? indent + l : ''))].join(eol);
}

// ---------------------------------------------------------------------------------------------------------------------
// Positions in the text

type Ranged = { range?: [number, number, number] | null };
export const rangeOf = (node: unknown): [number, number] => {
  const range = (node as Ranged).range!;
  return [range[0], range[1]];
};
export const lineStart = (s: string, pos: number) => s.lastIndexOf('\n', pos - 1) + 1;
export const column = (s: string, pos: number) => ' '.repeat(pos - lineStart(s, pos));
export const colonAfter = (s: string, key: Scalar) => s.indexOf(':', rangeOf(key)[1]) + 1;

/** Where the last value of a node ends (not the comments after it). */
export function lastEnd(s: string, node: unknown): number {
  if ((isMap(node) || isSeq(node)) && !node.flow && node.items.length > 0) {
    const last = node.items[node.items.length - 1];
    return isMap(node) ? pairEnd(s, last as Pair<Scalar, unknown>) : lastEnd(s, last);
  }
  return rangeOf(node)[1];
}

export function pairEnd(s: string, pair: Pair<Scalar, unknown>): number {
  const value = pair.value;
  if (value == null || (isScalar(value) && rangeOf(value)[0] === rangeOf(value)[1])) return colonAfter(s, pair.key);
  return lastEnd(s, value);
}

/** Before any blank lines that end at `pos`. */
export function beforeBlankLines(s: string, pos: number): number {
  let p = pos;
  while (p > 0 && s[p - 1] === '\n') {
    const start = lineStart(s, p - 1);
    if (s.slice(start, p).trim() !== '') break;
    p = start;
  }
  return p;
}

/** The start of the line after the one `pos` ends on. */
export function afterLine(s: string, pos: number): number {
  if (s[pos - 1] === '\n') return beforeBlankLines(s, pos);
  const i = s.indexOf('\n', pos);
  return i < 0 ? s.length : i + 1;
}

export const splice = (s: string, from: number, to: number, insert: string) => s.slice(0, from) + insert + s.slice(to);

/** Removes whole lines, without giving a file that had no final newline one. */
export function removeLines(s: string, from: number, to: number): string {
  let start = from;
  if (to === s.length && !s.endsWith('\n') && start > 0) start -= s[start - 2] === '\r' ? 2 : 1;
  return splice(s, start, to, '');
}

/** Inserts whole lines before the line at `pos` (or at the end of the text). */
export function insertLines(s: string, pos: number, lines: string[], eol: string): string {
  const chunk = lines.join(eol);
  if (pos === s.length && !s.endsWith('\n')) return `${s}${eol}${chunk}`;
  return splice(s, pos, pos, chunk + eol);
}

// ---------------------------------------------------------------------------------------------------------------------
// Editing

/** Replaces the value of a pair, keeping its quoting; `boolean` is written bare. */
export function replaceValue(s: string, pair: YamlPair, eol: string, value: string, flow = false, boolean = false, quoted = false): string {
  const old = pair.value;
  if (old == null || (isScalar(old) && rangeOf(old)[0] === rangeOf(old)[1])) {
    const at = colonAfter(s, pair.key);
    return splice(s, at, at, ` ${boolean ? value : inline(value, undefined, flow, quoted)}`);
  }
  if (!isScalar(old)) throw new FileError('field');
  if (boolean) return splice(s, ...rangeOf(old), value);
  return replaceScalar(s, old, `${column(s, rangeOf(pair.key)[0])}  `, eol, value, flow, quoted);
}

/** Replaces one scalar (a value or a list item); `indent` is that of the lines of a block. */
function replaceScalar(s: string, old: Scalar, indent: string, eol: string, value: string, flow: boolean, quoted = false): string {
  const [from, to] = rangeOf(old);
  const wasBlock = old.type === 'BLOCK_LITERAL' || old.type === 'BLOCK_FOLDED';
  const restOfLine = s.slice(to).split('\n', 1)[0]!.trim();
  const literal = quoted || flow || old.type === 'QUOTE_DOUBLE' || old.type === 'QUOTE_SINGLE' || (!wasBlock && restOfLine !== '') ? undefined : block(value, indent, eol);
  const written = literal ?? inline(value, wasBlock ? undefined : old.type, flow, quoted);
  if (!wasBlock) return splice(s, from, to, written);
  // A block ends with its newline, and blank lines after it are not the value's to lose.
  const content = beforeBlankLines(s, to);
  const newline = s[content - 1] === '\n' ? eol : '';
  return splice(s, from, to, written + newline + s.slice(content, to));
}

/** Refuses to take away a piece of a one-line or multi-line flow collection that holds a comment. */
function noComment(s: string, from: number, to: number): void {
  if (/(^|\s)#/.test(s.slice(from, to))) throw new FileError('unsafe');
}

/** Adds a field to a mapping, after the last field that precedes it in `order`. */
export function insertField(s: string, map: YamlMap, order: readonly string[], name: string, lines: (indent: string) => string[], eol: string): string {
  const rank = order.indexOf(name);
  const before = map.items.filter((p) => {
    const r = order.indexOf(String(p.key.value));
    return r >= 0 && r < rank;
  });
  let last = before[before.length - 1];
  const first = map.items[0]!.key;
  const start = rangeOf(first)[0];
  const indent = column(s, start);
  // The first line of a list item starts with its dash: nothing can go before it.
  if (!last && s.slice(lineStart(s, start), start).trim() !== '') last = map.items[0]!;
  const pos = last ? afterLine(s, pairEnd(s, last)) : lineStart(s, start);
  return insertLines(s, pos, lines(indent), eol);
}

/** Adds `name: value` to a one-line mapping, after the field that comes closest before it in `order`. */
function insertFlowField(s: string, map: YamlMap, order: readonly string[], name: string, written: string): string {
  const rank = order.indexOf(name);
  const rankOf = (p: YamlPair) => order.indexOf(String(p.key.value));
  const last = map.items.filter((p) => rankOf(p) >= 0 && rankOf(p) < rank).sort((a, b) => rankOf(a) - rankOf(b)).pop();
  if (last) {
    const at = pairEnd(s, last);
    return splice(s, at, at, `, ${name}: ${written}`);
  }
  const at = rangeOf(map.items[0]!.key)[0];
  return splice(s, at, at, `${name}: ${written}, `);
}

export function removeField(s: string, map: YAMLMap<unknown, unknown>, name: string): string {
  const index = map.items.findIndex((p) => (p.key as Scalar).value === name);
  const pair = map.items[index] as YamlPair;
  const [from] = rangeOf(pair.key);
  const next = map.items[index + 1] as YamlPair | undefined;
  if (map.flow) {
    const prev = map.items[index - 1] as YamlPair | undefined;
    if (!next && !prev) throw new FileError('unsafe');
    const [a, b] = next ? [from, rangeOf(next.key)[0]] : [pairEnd(s, prev!), pairEnd(s, pair)];
    noComment(s, a, b);
    return splice(s, a, b, '');
  }
  const start = lineStart(s, from);
  if (s.slice(start, from).trim() !== '') {
    // The first field of a list item: its line starts with the dash, which stays.
    if (!next) throw new FileError('unsafe');
    return splice(s, from, rangeOf(next.key)[0], '');
  }
  return removeLines(s, start, afterLine(s, pairEnd(s, pair)));
}

/** Where a mapping is in a parsed file: the root itself, or an item of one of its lists. */
export type Locate = (root: YamlMap) => YamlMap;
export const theRoot: Locate = (root) => root;

/** Sets a field of a mapping; `remove` takes the key out (or adds nothing). A boolean is written bare, `quoted` as in inline. */
export function setField(
  s: string, locate: Locate, order: readonly string[], name: string, value: string, remove: boolean, eol: string, boolean = false, quoted = false,
): string {
  const map = locate(parse(s));
  const pair = pairOf(map, name) as YamlPair | undefined;
  if (remove) return pair ? removeField(s, map, name) : s;
  if (pair) return replaceValue(s, pair, eol, value, !!map.flow, boolean, quoted);
  if (map.flow) return insertFlowField(s, map, order, name, boolean ? value : inline(value, undefined, true, quoted));
  const written = (indent: string) => (boolean ? value : ((quoted ? undefined : block(value, `${indent}  `, eol)) ?? inline(value, undefined, false, quoted)));
  return insertField(s, map, order, name, (indent) => [`${indent}${name}: ${written(indent)}`], eol);
}

/** The start of the line holding an item's dash. */
export function dashLine(s: string, item: unknown): number {
  let start = lineStart(s, rangeOf(item)[0]);
  while (start > 0 && !/^\s*-(\s|$)/.test(s.slice(start).split('\n', 1)[0]!)) start = lineStart(s, start - 1);
  return start;
}

/** The indent of a list's dashes: that of another list of the file, or two spaces. */
export function dashIndent(s: string, root: YamlMap): string {
  for (const pair of root.items) {
    const list = pair.value;
    if (isSeq(list) && !list.flow && list.items.length > 0) return /^ */.exec(s.slice(dashLine(s, list.items[0])))![0];
  }
  return '  ';
}

// ---------------------------------------------------------------------------------------------------------------------
// Lists of texts

/** The texts of a list field; empty when it is left out or null. */
export function textList(map: YAMLMap<unknown, unknown>, name: string): string[] {
  const node = pairOf(map, name)?.value;
  if (isNull(node)) return [];
  if (!isSeq(node)) throw new FileError('field');
  return node.items.map((item) => {
    if (!isScalar(item) || isNull(item)) throw new FileError('field');
    return String(item.value);
  });
}

/** The longest common subsequence, as pairs of indexes. */
function common(a: string[], b: string[]): [number, number][] {
  const length = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) length[i]![j] = a[i] === b[j] ? length[i + 1]![j + 1]! + 1 : Math.max(length[i + 1]![j]!, length[i]![j + 1]!);
  }
  const out: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) out.push([i++, j++]);
    else if (length[i + 1]![j]! >= length[i]![j + 1]!) i++;
    else j++;
  }
  return out;
}

/** Sets a list of texts, touching only the entries that changed. */
export function setTextList(s: string, locate: Locate, order: readonly string[], name: string, next: string[], eol: string): string {
  const root = parse(s);
  const map = locate(root);
  const old = textList(map, name);
  if (JSON.stringify(old) === JSON.stringify(next)) return s;
  const pair = pairOf(map, name) as YamlPair | undefined;
  if (next.length === 0) return pair ? removeField(s, map, name) : s;
  const lines = (indent: string, dash: string) => [`${indent}${name}:`, ...next.map((v) => `${dash}- ${inline(v, undefined, false)}`)];
  if (!pair) return insertField(s, map, order, name, (indent) => lines(indent, indent + dashIndent(s, root)), eol);
  const list = pair.value as YAMLSeq<Scalar>;
  // An empty or null field is written again.
  if (old.length === 0) {
    const from = rangeOf(pair.key)[0];
    const to = afterLine(s, pairEnd(s, pair));
    const indent = column(s, from);
    noComment(s, from, to);
    return splice(s, lineStart(s, from), to, lines(indent, indent + dashIndent(s, root)).join(eol) + (s[to - 1] === '\n' ? eol : ''));
  }
  const replace = (out: string, i: number, value: string) =>
    replaceScalar(out, list.items[i]!, `${column(s, rangeOf(pair.key)[0])}    `, eol, value, !!list.flow);
  if (list.flow) {
    let out = s;
    if (old.length === next.length) {
      for (let i = old.length - 1; i >= 0; i--) if (old[i] !== next[i]) out = replace(out, i, next[i]!);
      return out;
    }
    // Entries added or taken away: the list is written again, each kept entry as it was.
    noComment(s, ...rangeOf(list));
    const kept = new Map(common(old, next).map(([i, j]) => [j, s.slice(...rangeOf(list.items[i]))]));
    return splice(s, ...rangeOf(list), `[${next.map((v, j) => kept.get(j) ?? inline(v, undefined, true)).join(', ')}]`);
  }

  const dash = /^ */.exec(s.slice(dashLine(s, list.items[0])))![0];
  const matches: [number, number][] = [[-1, -1], ...common(old, next), [old.length, next.length]];
  let out = s;
  // The gaps between kept entries, last first, so that the positions before an edit stay true.
  for (let g = matches.length - 1; g > 0; g--) {
    const [oldFrom, newFrom] = [matches[g - 1]![0] + 1, matches[g - 1]![1] + 1];
    const [oldTo, newTo] = matches[g]!;
    const paired = Math.min(oldTo - oldFrom, newTo - newFrom);
    if (oldTo - oldFrom > paired) {
      out = removeLines(out, dashLine(s, list.items[oldFrom + paired]), afterLine(s, lastEnd(s, list.items[oldTo - 1])));
    } else if (newTo - newFrom > paired) {
      const at = oldFrom + paired > 0 ? afterLine(s, lastEnd(s, list.items[oldFrom + paired - 1])) : dashLine(s, list.items[0]);
      out = insertLines(out, at, next.slice(newFrom + paired, newTo).map((v) => `${dash}- ${inline(v, undefined, false)}`), eol);
    }
    for (let i = paired - 1; i >= 0; i--) out = replace(out, oldFrom + i, next[newFrom + i]!);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// A whole edit

/** A node as plain data, to compare what an edit must not have changed. */
export function shape(node: unknown): unknown {
  if (isMap(node)) return node.items.map((p) => [(p.key as Scalar).value, shape(p.value)]);
  if (isSeq(node)) return node.items.map(shape);
  if (isScalar(node)) return [node.type === 'PLAIN', node.value];
  return null;
}

export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The text of a file without its BOM. */
export const withoutBom = (source: string) => (source.startsWith(BOM) ? source.slice(1) : source);

/**
 * Edits the body of a file (its BOM kept aside): `edit` splices it, `intact` says whether the result reads back as
 * intended. The same string when nothing is edited; anything that goes wrong on the way is `unsafe`.
 */
export function editText(source: string, edit: (body: string, eol: string) => string, intact: (before: string, after: string) => boolean): string {
  const body = withoutBom(source);
  const eol = body.includes('\r\n') ? '\r\n' : '\n';
  try {
    const out = edit(body, eol);
    if (out === body) return source;
    if (!intact(body, out)) throw new FileError('unsafe');
    return source.slice(0, source.length - body.length) + out;
  } catch (error) {
    if (error instanceof FileError && error.code !== 'syntax') throw error;
    throw new FileError('unsafe');
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Records of plain fields

/** The editable fields of one kind of record, held by one mapping. */
export interface RecordSpec {
  /** The order of the record's fields in its file. */
  order: readonly string[];
  /** Text fields, with their defaults. */
  texts: Readonly<Record<string, string>>;
  /** Text fields that are not written without quotes; a quoted one keeps its style. */
  quoted?: readonly string[];
  /** Boolean fields, with their defaults. */
  flags?: Readonly<Record<string, boolean>>;
  /** Fields that are lists of texts. */
  lists?: readonly string[];
}

export type RecordValues = Record<string, string | boolean | string[]>;

export function readRecord(map: YamlMap, spec: RecordSpec): RecordValues {
  return Object.fromEntries([
    ...Object.entries(spec.texts).map(([name, fallback]) => [name, text(map, name) ?? fallback]),
    ...Object.entries(spec.flags ?? {}).map(([name, fallback]) => [name, flag(map, name, fallback)]),
    ...(spec.lists ?? []).map((name) => [name, textList(map, name)]),
  ]) as RecordValues;
}

/** The file with the fields of the located record that differ in `next`; the same string when none does. */
export function editRecord(source: string, locate: Locate, spec: RecordSpec, next: RecordValues): string {
  const current = readRecord(locate(parse(withoutBom(source))), spec);
  const names = [...Object.keys(spec.texts), ...Object.keys(spec.flags ?? {}), ...(spec.lists ?? [])];
  const changed = names.filter((name) => !same(current[name], next[name]));
  return editText(source, (body, eol) => {
    let out = body;
    for (const name of changed) {
      const value = next[name]!;
      if (Array.isArray(value)) out = setTextList(out, locate, spec.order, name, value, eol);
      else if (typeof value === 'string') out = setField(out, locate, spec.order, name, value, value === spec.texts[name], eol, false, spec.quoted?.includes(name));
      else {
        // A default is written only where the file already has the field.
        const absent = !pairOf(locate(parse(out)), name);
        out = setField(out, locate, spec.order, name, String(value), absent && value === spec.flags![name], eol, true);
      }
    }
    return out;
  }, (before, after) => {
    // Everything but the changed fields reads as before, comments aside.
    const rest = (s: string) => {
      const root = parse(s);
      const map = locate(root);
      map.items = map.items.filter((p) => !changed.includes(String(p.key.value)));
      return shape(root);
    };
    const read = readRecord(locate(parse(after)), spec);
    return names.every((name) => same(read[name], next[name])) && same(rest(before), rest(after));
  });
}

/** A text the form gives back for one of the file: left as the file has it unless it really differs. */
export function keptText(old: string, value: string): string {
  const next = value.trim();
  if (next === old.trim()) return old;
  // A block text ends with a newline, which it keeps.
  return next && old.endsWith('\n') ? `${next}\n` : next;
}
