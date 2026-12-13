import { describe, expect, it } from 'vitest';
import type { Category } from '../../api/partbook/generated/model';
import { categoryOptions, categoryPath, categoryTree } from './categories';

const cat = (id: string, name: string, parentId: string | null, ancestorIds: string[]): Category =>
  ({ id, name, parentId, ancestorIds, version: 1, description: '' }) as Category;

const all = [
  cat('screws', 'Screws', 'fasteners', ['hardware', 'fasteners']),
  cat('hardware', 'Hardware', null, []),
  cat('electronics', 'Electronics', null, []),
  cat('fasteners', 'Fasteners', 'hardware', ['hardware']),
  cat('nuts', 'nuts', 'fasteners', ['hardware', 'fasteners']),
];

describe('categoryTree', () => {
  it('orders depth first, siblings by name ignoring case', () => {
    expect(categoryTree(all).map((n) => `${n.depth}:${n.category.id}`)).toEqual([
      '0:electronics',
      '0:hardware',
      '1:fasteners',
      '2:nuts',
      '2:screws',
    ]);
  });
  it('treats a category whose parent is missing as top-level', () => {
    expect(categoryTree([cat('a', 'A', 'gone', ['gone'])]).map((n) => n.depth)).toEqual([0]);
  });
  it('does not loop on a cycle', () => {
    const cyc = [cat('a', 'A', 'b', []), cat('b', 'B', 'a', [])];
    expect(categoryTree(cyc)).toEqual([]);
  });
});

describe('categoryPath', () => {
  it('joins the ancestors and the category', () => {
    expect(categoryPath(all, 'screws')).toBe('Hardware / Fasteners / Screws');
    expect(categoryPath(all, 'hardware')).toBe('Hardware');
  });
  it('is empty for an unknown id', () => expect(categoryPath(all, 'nope')).toBe(''));
});

describe('categoryOptions', () => {
  it('indents by depth', () => {
    const labels = categoryOptions(all).map((o) => o.label);
    expect(labels[0]).toBe('Electronics');
    expect(labels[2]).toBe(' Fasteners');
    expect(labels[4]).toBe('  Screws');
  });
});
