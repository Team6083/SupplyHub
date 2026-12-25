/*
 * One part file of an external source: its own fields and parameters, read and edited (see lib/yamlEdit.ts). The
 * manufacturer and supplier parts nested in it are edited by linkFile.ts.
 */
import { isMap, isSeq, type YAMLMap, type YAMLSeq } from 'yaml';
import {
  afterLine, column, dashIndent, dashLine, editText, FileError as PartFileError, flag, inline, insertField, insertLines, isNull, lastEnd, lineStart, pairEnd,
  pairOf, parse, rangeOf, removeField, removeLines, replaceValue, same, setField, setTextList, shape, splice, text, textList, theRoot, withoutBom,
  type YamlMap, type YamlPair,
} from '../../lib/yamlEdit';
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
  /** Keys of the parameter templates the variants of a template part fill in. */
  variantParameters: string[];
  parameters: FileParameter[];
}

export { PartFileError };

/** The order of a part file's fields. */
const ORDER = [
  'key', 'adopt', 'name', 'description', 'category', 'variantOf', 'unit', 'trackingMode', 'isTemplate', 'isVirtual',
  'isPurchaseable', 'isAssembly', 'variantParameters', 'parameters', 'manufacturerParts', 'supplierParts',
];
const TEXTS = ['name', 'description', 'category', 'unit', 'trackingMode'] as const;
const FLAGS = ['isTemplate', 'isVirtual', 'isPurchaseable', 'isAssembly'] as const;
const EDITED: string[] = [...TEXTS, ...FLAGS, 'variantParameters', 'parameters'];
const DEFAULTS = { description: '', unit: '', trackingMode: 'quantity', isTemplate: false, isVirtual: false, isPurchaseable: true, isAssembly: false } as const;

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
    variantParameters: textList(root, 'variantParameters'),
    parameters: parametersOf(root),
  };
}

export function readPartFile(source: string): FilePart {
  return fields(parse(withoutBom(source)));
}

// ---------------------------------------------------------------------------------------------------------------------
// Editing

function parameterLines(p: FileParameter, dash: string): string[] {
  return [
    `${dash}- template: ${inline(p.template, undefined, false)}`,
    `${dash}  value: ${inline(p.value, undefined, false)}`,
    ...(p.unit ? [`${dash}  unit: ${inline(p.unit, undefined, false)}`] : []),
  ];
}

const listOf = (s: string) => pairOf(parse(s), 'parameters')!.value as YAMLSeq<YamlMap>;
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
  if (from.value !== to.value) out = replaceValue(out, pairOf(item, 'value') as YamlPair, eol, to.value, flow);
  if (from.unit === to.unit) return out;
  item = itemOf(out, to.template);
  const unit = pairOf(item, 'unit') as YamlPair | undefined;
  if (!to.unit) return unit ? removeField(out, item, 'unit') : out;
  if (unit) return replaceValue(out, unit, eol, to.unit, flow);
  const value = pairOf(item, 'value') as YamlPair;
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
  const pair = pairOf(root, 'parameters') as YamlPair | undefined;
  if (next.length === 0) return removeField(out, root, 'parameters');

  const whole = (indent: string, dash: string) => [`${indent}parameters:`, ...next.flatMap((p) => parameterLines(p, dash))];
  if (!pair) return insertField(out, root, ORDER, 'parameters', (indent) => whole(indent, indent + dashIndent(out, root)), eol);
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

const sorted = (part: FilePart) => ({ ...part, parameters: [...part.parameters].sort((a, b) => a.template.localeCompare(b.template)) });

function intact(before: string, after: string, next: FilePart): boolean {
  const old = parse(before);
  const edited = parse(after);
  const others = (root: YamlMap) => root.items.filter((p) => !EDITED.includes(String(p.key.value))).map((p) => [p.key.value, shape(p.value)]);
  const untouched = (root: YamlMap, name: string) => shape(pairOf(root, name)?.value);
  const oldFields = fields(old);
  const kept = [...TEXTS, ...FLAGS, 'variantParameters' as const].filter((name) => same(oldFields[name], next[name]) && !(name === 'variantParameters' && oldFields.isTemplate && !next.isTemplate));
  return (
    same(sorted(fields(edited)), sorted(next)) &&
    same(others(old), others(edited)) &&
    kept.every((name) => same(untouched(old, name), untouched(edited, name)))
  );
}

/**
 * The file with the fields of `next` that differ from what it says; the same string when none does. The key and
 * variantOf are never changed.
 */
export function editPartFile(source: string, next: FilePart): string {
  const current = readPartFile(source);
  const target: FilePart = { ...next, key: current.key, variantOf: current.variantOf };
  return editText(source, (body, eol) => {
    let out = body;
    for (const name of TEXTS) {
      if (target[name] === current[name]) continue;
      const isDefault = name in DEFAULTS && target[name] === DEFAULTS[name as keyof typeof DEFAULTS];
      out = setField(out, theRoot, ORDER, name, target[name], isDefault, eol);
    }
    for (const name of FLAGS) {
      if (target[name] === current[name]) continue;
      // A default is written only where the file already has the field.
      const absent = !pairOf(parse(out), name);
      out = setField(out, theRoot, ORDER, name, String(target[name]), absent && target[name] === DEFAULTS[name], eol, true);
    }
    // A part that stops being a template loses the field, also an empty one.
    if (current.isTemplate && !target.isTemplate && target.variantParameters.length === 0) {
      const root = parse(out);
      if (pairOf(root, 'variantParameters')) out = removeField(out, root, 'variantParameters');
    } else {
      out = setTextList(out, theRoot, ORDER, 'variantParameters', target.variantParameters, eol);
    }
    return setParameters(out, current.parameters, target.parameters, eol);
  }, (before, after) => intact(before, after, target));
}
