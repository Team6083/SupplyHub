import type { Category } from '../../api/partbook/generated/model';

/** A category with its depth in the tree (0 for a top-level one), in tree order. */
export interface CategoryNode {
  category: Category;
  depth: number;
}

/** Depth-first tree order: each category followed by its subcategories, siblings by name. Orphans count as top-level. */
export function categoryTree(categories: readonly Category[]): CategoryNode[] {
  const ids = new Set(categories.map((c) => c.id));
  const children = new Map<string | null, Category[]>();
  for (const c of categories) {
    const key = c.parentId && ids.has(c.parentId) ? c.parentId : null;
    children.set(key, [...(children.get(key) ?? []), c]);
  }
  const byName = (a: Category, b: Category) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id);
  const out: CategoryNode[] = [];
  const walk = (parent: string | null, depth: number, seen: Set<string>) => {
    for (const c of [...(children.get(parent) ?? [])].sort(byName)) {
      if (seen.has(c.id)) continue; // a cycle would never end
      out.push({ category: c, depth });
      walk(c.id, depth + 1, new Set([...seen, c.id]));
    }
  };
  walk(null, 0, new Set());
  return out;
}

/** "Hardware / Fasteners / Screws": the names from the top-level category down to the category itself. */
export function categoryPath(categories: readonly Category[], id: string): string {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const self = byId.get(id);
  if (!self) return '';
  return [...self.ancestorIds.map((a) => byId.get(a)?.name).filter((n): n is string => !!n), self.name].join(' / ');
}

/** Options for a select, the tree shown by indentation. */
export function categoryOptions(categories: readonly Category[]): { value: string; label: string }[] {
  return categoryTree(categories).map(({ category, depth }) => ({ value: category.id, label: `${' '.repeat(depth)}${category.name}` }));
}
