import { structuredPatch, type StructuredPatchHunk } from 'diff';

/** Quoted the way git quotes a name that needs it. */
const quoted = (name: string) => (/["\\]/.test(name) ? `"${name.replace(/["\\]/g, '\\$&')}"` : name);

/** How often the lines a hunk expects appear in the old file. */
function places(oldLines: string[], hunk: StructuredPatchHunk): number {
  const wanted = hunk.lines.filter((l) => l.startsWith(' ') || l.startsWith('-')).map((l) => l.slice(1));
  let count = 0;
  for (let i = 0; i + wanted.length <= oldLines.length; i++) {
    if (wanted.every((line, j) => oldLines[i + j] === line)) count++;
  }
  return count;
}

/**
 * The hunks from `before` to `after`, with three lines of context, or more where those lines appear more than once:
 * `git apply` looks for a hunk's lines elsewhere when they have moved, and must not find another place that looks alike.
 */
export function diffHunks(before: string, after: string): StructuredPatchHunk[] {
  const oldLines = before.split('\n');
  for (let context = 3; ; context++) {
    const { hunks } = structuredPatch('a', 'b', before, after, undefined, undefined, { context });
    if (context >= oldLines.length || hunks.every((h) => places(oldLines, h) <= 1)) return hunks;
  }
}

/** A patch of one file that `git apply` accepts from the root of the repository; "" when nothing differs. */
export function gitPatch(path: string, before: string, after: string): string {
  if (before === after) return '';
  const a = quoted(`a/${path}`);
  const b = quoted(`b/${path}`);
  // git ends a name that holds a space with a tab, so that it is not cut there.
  const end = path.includes(' ') ? '\t' : '';
  const lines = [`diff --git ${a} ${b}`, `--- ${a}${end}`, `+++ ${b}${end}`];
  for (const h of diffHunks(before, after)) {
    lines.push(`@@ -${h.oldLines ? h.oldStart : h.oldStart - 1},${h.oldLines} +${h.newLines ? h.newStart : h.newStart - 1},${h.newLines} @@`, ...h.lines);
  }
  return `${lines.join('\n')}\n`;
}

/** The patch's file name: a key holds only lowercase letters, digits, ".", "_" and "-". */
export const patchFileName = (key: string) => `${/^[a-z0-9][a-z0-9._-]*$/.test(key) ? key : 'part'}.patch`;
