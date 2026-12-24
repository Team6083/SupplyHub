/*
 * One part file of an external source (the YAML format of partbook-sync), read and edited. Pure: no React, no I/O.
 *
 * Editing splices the text at the parser's node positions instead of writing the document out again, so comments, key
 * order, unknown fields and every untouched line stay byte for byte. The result is read back and compared before it is
 * returned. Text is taken as written (the failsafe schema): no scalar ever becomes a number.
 */
import { isAlias, isMap, isScalar, isSeq, parseDocument, visit, type Pair, type Scalar, type YAMLMap, type YAMLSeq } from 'yaml';
import { TRACKING_MODES } from './partForm';

export interface FileParameter {
  template: string;
  value: string;
  /** "" when the file gives none. */
  unit: string;
}

/** The fields of a part file that can be edited here (and the key and variantOf, which cannot), defaults filled in. */
export interface FilePart {
  key: string;
  name: string;
  description: string;
  category: string;
  variantOf: string | null;
  /** "" counts in pieces. */
  unit: string;
  trackingMode: (typeof TRACKING_MODES)[number];
  isTemplate: boolean;
  isVirtual: boolean;
  isPurchaseable: boolean;
  isAssembly: boolean;
  parameters: FileParameter[];
}

/**
 * Why a file cannot be edited: `syntax` is not valid YAML; `layout` uses something that is not edited here (anchors,
 * several documents, tags, a root that is not a block mapping); `field` holds a value of the wrong kind; `unsafe` is an
 * edit whose result would not read back as intended.
 */
export class PartFileError extends Error {
  constructor(readonly code: 'syntax' | 'layout' | 'field' | 'unsafe') {
    super(code);
    this.name = 'PartFileError';
  }
}

const BOM = '\uFEFF';
/** The order of a part file's fields. */
const ORDER = [
  'key', 'adopt', 'name', 'description', 'category', 'variantOf', 'unit', 'trackingMode', 'isTemplate', 'isVirtual',
  'isPurchaseable', 'isAssembly', 'parameters', 'manufacturerParts', 'supplierParts',
];
const TEXTS = ['name', 'description', 'category', 'unit', 'trackingMode'] as const;
const FLAGS = ['isTemplate', 'isVirtual', 'isPurchaseable', 'isAssembly'] as const;
const EDITED: string[] = [...TEXTS, ...FLAGS, 'parameters'];
const DEFAULTS = { description: '', unit: '', trackingMode: 'quantity', isTemplate: false, isVirtual: false, isPurchaseable: true, isAssembly: false } as const;

const NULL_RE = /^(~|null|Null|NULL)?$/;
const BOOL_RE = /^(true|True|TRUE|false|False|FALSE)$/;
// Characters that only a double-quoted scalar can hold safely (some YAML readers break lines at the last three).
// eslint-disable-next-line no-control-regex
const SPECIAL_RE = /[\x00-\x1f\x7f-\x9f\u2028\u2029\uFEFF]/;

// ---------------------------------------------------------------------------------------------------------------------
// Reading

function parse(text: string): YAMLMap<Scalar, unknown> {
  const doc = parseDocument(text, { schema: 'failsafe' });
  if (doc.errors.length > 0) throw new PartFileError(doc.errors.some((e) => e.code === 'MULTIPLE_DOCS') ? 'layout' : 'syntax');
  const root = doc.contents;
  if (!isMap(root) || root.flow) throw new PartFileError('layout');
  visit(doc, {
    Node: (_, node) => {
      if (isAlias(node) || node.anchor || (node.tag && node.tag !== 'tag:yaml.org,2002:str')) throw new PartFileError('layout');
    },
    Pair: (_, pair) => {
      if (!isScalar(pair.key)) throw new PartFileError('layout');
    },
  });
  return root as YAMLMap<Scalar, unknown>;
}

const pairOf = (map: YAMLMap<unknown, unknown>, name: string) =>
  map.items.find((p) => (p.key as Scalar).value === name) as Pair<Scalar, unknown> | undefined;

const isNull = (node: unknown) => node == null || (isScalar(node) && node.type === 'PLAIN' && NULL_RE.test(String(node.value)));

/** The text of a field, or null when it is left out or null. */
function text(map: YAMLMap<unknown, unknown>, name: string): string | null {
  const value = pairOf(map, name)?.value;
  if (isNull(value)) return null;
  if (!isScalar(value)) throw new PartFileError('field');
  return String(value.value);
}

function flag(map: YAMLMap<unknown, unknown>, name: string, fallback: boolean): boolean {
  const value = pairOf(map, name)?.value;
  if (isNull(value)) return fallback;
  if (!isScalar(value) || value.type !== 'PLAIN' || !BOOL_RE.test(String(value.value))) throw new PartFileError('field');
  return String(value.value).toLowerCase() === 'true';
}

function parametersOf(root: YAMLMap<unknown, unknown>): FileParameter[] {
  const node = pairOf(root, 'parameters')?.value;
  if (isNull(node)) return [];
  if (!isSeq(node)) throw new PartFileError('field');
  const out = node.items.map((item) => {
    if (!isMap(item)) throw new PartFileError('field');
    const template = text(item, 'template');
    const value = text(item, 'value');
    if (!template || value === null) throw new PartFileError('field');
    return { template, value, unit: text(item, 'unit') ?? '' };
  });
  if (new Set(out.map((p) => p.template)).size !== out.length) throw new PartFileError('field');
  return out;
}

function fields(root: YAMLMap<unknown, unknown>): FilePart {
  const trackingMode = text(root, 'trackingMode') ?? 'quantity';
  if (!(TRACKING_MODES as readonly string[]).includes(trackingMode)) throw new PartFileError('field');
  return {
    key: text(root, 'key') ?? '',
    name: text(root, 'name') ?? '',
    description: text(root, 'description') ?? '',
    category: text(root, 'category') ?? '',
    variantOf: text(root, 'variantOf') || null,
    unit: text(root, 'unit') ?? '',
    trackingMode: trackingMode as FilePart['trackingMode'],
    isTemplate: flag(root, 'isTemplate', false),
    isVirtual: flag(root, 'isVirtual', false),
    isPurchaseable: flag(root, 'isPurchaseable', true),
    isAssembly: flag(root, 'isAssembly', false),
    parameters: parametersOf(root),
  };
}

export function readPartFile(source: string): FilePart {
  return fields(parse(source.startsWith(BOM) ? source.slice(1) : source));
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

/** A one-line scalar, keeping the quoting of the value it replaces. */
function inline(value: string, oldType: Scalar['type'], flow: boolean): string {
  if (oldType === 'QUOTE_SINGLE' && !SPECIAL_RE.test(value)) return `'${value.replace(/'/g, "''")}'`;
  if (oldType !== 'QUOTE_DOUBLE' && plainSafe(value, flow)) return value;
  return doubleQuoted(value);
}

/** A literal block for a text of several lines, or undefined when a block would not keep it exactly. */
function block(value: string, indent: string, eol: string): string | undefined {
  // eslint-disable-next-line no-control-regex
  if (!value.includes('\n') || /[\x00-\x09\x0b-\x1f\x7f-\x9f\u2028\u2029\uFEFF]/.test(value) || /^\s/.test(value) || value.endsWith('\n\n')) return undefined;
  const clip = value.endsWith('\n');
  const lines = (clip ? value.slice(0, -1) : value).split('\n');
  return [clip ? '|' : '|-', ...lines.map((l) => (l ? indent + l : ''))].join(eol);
}

// ---------------------------------------------------------------------------------------------------------------------
// Positions in the text

type Ranged = { range?: [number, number, number] | null };
const rangeOf = (node: unknown): [number, number] => {
  const range = (node as Ranged).range!;
  return [range[0], range[1]];
};
const lineStart = (s: string, pos: number) => s.lastIndexOf('\n', pos - 1) + 1;
const column = (s: string, pos: number) => ' '.repeat(pos - lineStart(s, pos));
const colonAfter = (s: string, key: Scalar) => s.indexOf(':', rangeOf(key)[1]) + 1;

/** Where the last value of a node ends (not the comments after it). */
function lastEnd(s: string, node: unknown): number {
  if ((isMap(node) || isSeq(node)) && !node.flow && node.items.length > 0) {
    const last = node.items[node.items.length - 1];
    return isMap(node) ? pairEnd(s, last as Pair<Scalar, unknown>) : lastEnd(s, last);
  }
  return rangeOf(node)[1];
}

function pairEnd(s: string, pair: Pair<Scalar, unknown>): number {
  const value = pair.value;
  if (value == null || (isScalar(value) && rangeOf(value)[0] === rangeOf(value)[1])) return colonAfter(s, pair.key);
  return lastEnd(s, value);
}

/** Before any blank lines that end at `pos`. */
function beforeBlankLines(s: string, pos: number): number {
  let p = pos;
  while (p > 0 && s[p - 1] === '\n') {
    const start = lineStart(s, p - 1);
    if (s.slice(start, p).trim() !== '') break;
    p = start;
  }
  return p;
}

/** The start of the line after the one `pos` ends on. */
function afterLine(s: string, pos: number): number {
  if (s[pos - 1] === '\n') return beforeBlankLines(s, pos);
  const i = s.indexOf('\n', pos);
  return i < 0 ? s.length : i + 1;
}

const splice = (s: string, from: number, to: number, insert: string) => s.slice(0, from) + insert + s.slice(to);

/** Removes whole lines, without giving a file that had no final newline one. */
function removeLines(s: string, from: number, to: number): string {
  let start = from;
  if (to === s.length && !s.endsWith('\n') && start > 0) start -= s[start - 2] === '\r' ? 2 : 1;
  return splice(s, start, to, '');
}

/** Inserts whole lines before the line at `pos` (or at the end of the text). */
function insertLines(s: string, pos: number, lines: string[], eol: string): string {
  const chunk = lines.join(eol);
  if (pos === s.length && !s.endsWith('\n')) return `${s}${eol}${chunk}`;
  return splice(s, pos, pos, chunk + eol);
}

// ---------------------------------------------------------------------------------------------------------------------
// Editing

/** Replaces the value of a pair; `write` gets the value's old quoting and the indent of a block under the key. */
function replaceValue(s: string, pair: Pair<Scalar, unknown>, eol: string, value: string, flow = false, boolean = false): string {
  const old = pair.value;
  const indent = `${column(s, rangeOf(pair.key)[0])}  `;
  if (old == null || (isScalar(old) && rangeOf(old)[0] === rangeOf(old)[1])) {
    const at = colonAfter(s, pair.key);
    return splice(s, at, at, ` ${boolean ? value : inline(value, undefined, flow)}`);
  }
  if (!isScalar(old)) throw new PartFileError('field');
  const [from, to] = rangeOf(old);
  if (boolean) return splice(s, from, to, value);
  const wasBlock = old.type === 'BLOCK_LITERAL' || old.type === 'BLOCK_FOLDED';
  const restOfLine = s.slice(to).split('\n', 1)[0]!.trim();
  const literal = flow || old.type === 'QUOTE_DOUBLE' || old.type === 'QUOTE_SINGLE' || (!wasBlock && restOfLine !== '') ? undefined : block(value, indent, eol);
  const written = literal ?? inline(value, wasBlock ? undefined : old.type, flow);
  if (!wasBlock) return splice(s, from, to, written);
  // A block ends with its newline, and blank lines after it are not the value's to lose.
  const content = beforeBlankLines(s, to);
  const newline = s[content - 1] === '\n' ? eol : '';
  return splice(s, from, to, written + newline + s.slice(content, to));
}

/** Adds a field to the root mapping, after the last field that precedes it in the format's order. */
function insertField(s: string, root: YAMLMap<Scalar, unknown>, name: string, lines: (indent: string) => string[], eol: string): string {
  const rank = ORDER.indexOf(name);
  const before = root.items.filter((p) => {
    const r = ORDER.indexOf(String(p.key.value));
    return r >= 0 && r < rank;
  });
  const last = before[before.length - 1];
  const first = root.items[0]!.key;
  const indent = column(s, rangeOf(first)[0]);
  const pos = last ? afterLine(s, pairEnd(s, last as Pair<Scalar, unknown>)) : lineStart(s, rangeOf(first)[0]);
  return insertLines(s, pos, lines(indent), eol);
}

function removeField(s: string, map: YAMLMap<unknown, unknown>, name: string): string {
  const index = map.items.findIndex((p) => (p.key as Scalar).value === name);
  const pair = map.items[index] as Pair<Scalar, unknown>;
  const [from] = rangeOf(pair.key);
  const start = lineStart(s, from);
  if (s.slice(start, from).trim() !== '') {
    // The first field of a list item: its line starts with the dash, which stays.
    const next = map.items[index + 1] as Pair<Scalar, unknown> | undefined;
    if (!next) throw new PartFileError('unsafe');
    return splice(s, from, rangeOf(next.key)[0], '');
  }
  return removeLines(s, start, afterLine(s, pairEnd(s, pair)));
}

/** Sets a field of the root; `remove` takes the key out (or adds nothing). A boolean is written bare. */
function setField(s: string, name: string, value: string, remove: boolean, eol: string, boolean = false): string {
  const root = parse(s);
  const pair = pairOf(root, name) as Pair<Scalar, unknown> | undefined;
  if (remove) return pair ? removeField(s, root, name) : s;
  if (pair) return replaceValue(s, pair, eol, value, false, boolean);
  const written = (indent: string) => (boolean ? value : (block(value, `${indent}  `, eol) ?? inline(value, undefined, false)));
  return insertField(s, root, name, (indent) => [`${indent}${name}: ${written(indent)}`], eol);
}

function parameterLines(p: FileParameter, dash: string): string[] {
  return [
    `${dash}- template: ${inline(p.template, undefined, false)}`,
    `${dash}  value: ${inline(p.value, undefined, false)}`,
    ...(p.unit ? [`${dash}  unit: ${inline(p.unit, undefined, false)}`] : []),
  ];
}

/** The indent of a list's dashes: of the list itself, of another list of the file, or two spaces. */
function dashIndent(s: string, root: YAMLMap<Scalar, unknown>): string {
  for (const name of ['parameters', 'manufacturerParts', 'supplierParts']) {
    const list = pairOf(root, name)?.value;
    if (isSeq(list) && !list.flow && list.items.length > 0) return /^ */.exec(s.slice(dashLine(s, list.items[0])))![0];
  }
  return '  ';
}

/** The start of the line holding an item's dash. */
function dashLine(s: string, item: unknown): number {
  let start = lineStart(s, rangeOf(item)[0]);
  while (start > 0 && !/^\s*-(\s|$)/.test(s.slice(start).split('\n', 1)[0]!)) start = lineStart(s, start - 1);
  return start;
}

const listOf = (s: string) => pairOf(parse(s), 'parameters')!.value as YAMLSeq<YAMLMap<Scalar, unknown>>;
const itemOf = (s: string, template: string) => listOf(s).items.find((i) => text(i, 'template') === template)!;

function changeParameter(s: string, from: FileParameter, to: FileParameter, eol: string): string {
  let out = s;
  let item = itemOf(out, to.template);
  const flow = !!item.flow || !!listOf(out).flow;
  if (flow && !from.unit !== !to.unit) {
    // Adding or removing a field of a one-line item writes the item again.
    const [start, end] = rangeOf(item);
    const parts = [`template: ${inline(to.template, undefined, true)}`, `value: ${inline(to.value, undefined, true)}`, ...(to.unit ? [`unit: ${inline(to.unit, undefined, true)}`] : [])];
    return splice(out, start, end, `{${parts.join(', ')}}`);
  }
  if (from.value !== to.value) out = replaceValue(out, pairOf(item, 'value') as Pair<Scalar, unknown>, eol, to.value, flow);
  if (from.unit === to.unit) return out;
  item = itemOf(out, to.template);
  const unit = pairOf(item, 'unit') as Pair<Scalar, unknown> | undefined;
  if (!to.unit) return unit ? removeField(out, item, 'unit') : out;
  if (unit) return replaceValue(out, unit, eol, to.unit, flow);
  const value = pairOf(item, 'value') as Pair<Scalar, unknown>;
  const indent = column(out, rangeOf(value.key)[0]);
  return insertLines(out, afterLine(out, pairEnd(out, value)), [`${indent}unit: ${inline(to.unit, undefined, false)}`], eol);
}

function setParameters(s: string, current: FileParameter[], next: FileParameter[], eol: string): string {
  const wanted = new Map(next.map((p) => [p.template, p]));
  const had = new Set(current.map((p) => p.template));
  const removed = current.filter((p) => !wanted.has(p.template));
  const added = next.filter((p) => !had.has(p.template));
  const changed = current.filter((p) => {
    const to = wanted.get(p.template);
    return to && (to.value !== p.value || to.unit !== p.unit);
  });
  if (removed.length + added.length + changed.length === 0) return s;

  let out = s;
  let root = parse(out);
  const pair = pairOf(root, 'parameters') as Pair<Scalar, unknown> | undefined;
  if (next.length === 0) return removeField(out, root, 'parameters');

  const whole = (indent: string, dash: string) => [`${indent}parameters:`, ...next.flatMap((p) => parameterLines(p, dash))];
  if (!pair) return insertField(out, root, 'parameters', (indent) => whole(indent, indent + dashIndent(out, root)), eol);
  const list = pair.value;
  // An empty list, or items added to or taken from a one-line list: the field is written again.
  if (!isSeq(list) || list.items.length === 0 || (list.flow && removed.length + added.length > 0)) {
    const [from] = rangeOf(pair.key);
    const indent = column(out, from);
    const to = afterLine(out, pairEnd(out, pair));
    const lines = whole(indent, indent + dashIndent(out, root));
    return splice(out, lineStart(out, from), to, lines.join(eol) + (out[to - 1] === '\n' ? eol : ''));
  }

  for (const p of changed) out = changeParameter(out, p, wanted.get(p.template)!, eol);
  // New items go in before old ones are taken out, so that there is always one to take the indent from.
  if (added.length > 0) {
    root = parse(out);
    const items = listOf(out);
    const dash = dashIndent(out, root);
    out = insertLines(out, afterLine(out, lastEnd(out, items)), added.flatMap((p) => parameterLines(p, dash)), eol);
  }
  for (const p of removed) {
    const item = itemOf(out, p.template);
    out = removeLines(out, dashLine(out, item), afterLine(out, lastEnd(out, item)));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Checking the result

/** A node as plain data, to compare what an edit must not have changed. */
function shape(node: unknown): unknown {
  if (isMap(node)) return node.items.map((p) => [(p.key as Scalar).value, shape(p.value)]);
  if (isSeq(node)) return node.items.map(shape);
  if (isScalar(node)) return [node.type === 'PLAIN', node.value];
  return null;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (part: FilePart) => ({ ...part, parameters: [...part.parameters].sort((a, b) => a.template.localeCompare(b.template)) });

function check(before: string, after: string, next: FilePart): void {
  const old = parse(before);
  const edited = parse(after);
  const others = (root: YAMLMap<Scalar, unknown>) => root.items.filter((p) => !EDITED.includes(String(p.key.value))).map((p) => [p.key.value, shape(p.value)]);
  const untouched = (root: YAMLMap<Scalar, unknown>, name: string) => shape(pairOf(root, name)?.value);
  const oldFields = fields(old);
  const kept = [...TEXTS, ...FLAGS].filter((name) => oldFields[name] === next[name]);
  if (
    !same(sorted(fields(edited)), sorted(next)) ||
    !same(others(old), others(edited)) ||
    kept.some((name) => !same(untouched(old, name), untouched(edited, name)))
  ) throw new PartFileError('unsafe');
}

/**
 * The file with the fields of `next` that differ from what it says; the same string when none does. The key and
 * variantOf are never changed.
 */
export function editPartFile(source: string, next: FilePart): string {
  const bom = source.startsWith(BOM) ? BOM : '';
  const body = source.slice(bom.length);
  const current = readPartFile(body);
  const target: FilePart = { ...next, key: current.key, variantOf: current.variantOf };
  const eol = body.includes('\r\n') ? '\r\n' : '\n';
  try {
    let out = body;
    for (const name of TEXTS) {
      if (target[name] === current[name]) continue;
      const isDefault = name in DEFAULTS && target[name] === DEFAULTS[name as keyof typeof DEFAULTS];
      out = setField(out, name, target[name], isDefault, eol);
    }
    for (const name of FLAGS) {
      if (target[name] === current[name]) continue;
      // A default is written only where the file already has the field.
      const absent = !pairOf(parse(out), name);
      out = setField(out, name, String(target[name]), absent && target[name] === DEFAULTS[name], eol, true);
    }
    out = setParameters(out, current.parameters, target.parameters, eol);
    if (out === body) return source;
    check(body, out, target);
    return bom + out;
  } catch (error) {
    if (error instanceof PartFileError && error.code !== 'syntax') throw error;
    throw new PartFileError('unsafe');
  }
}
