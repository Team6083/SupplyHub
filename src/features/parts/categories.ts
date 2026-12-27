import type { Category } from '../../api/partbook/generated/model';

/** A category with its depth in the tree (0 for a top-level one), in tree order. */
export interface CategoryNode {
  category: Category;
  depth: number;
}

/** A category with its subcategories. */
export interface CategoryBranch {
  category: Category;
  children: CategoryBranch[];
}

/** The categories as a tree, siblings by name. Orphans count as top-level. */
export function categoryForest(categories: readonly Category[]): CategoryBranch[] {
  const ids = new Set(categories.map((c) => c.id));
  const children = new Map<string | null, Category[]>();
  for (const c of categories) {
    const key = c.parentId && ids.has(c.parentId) ? c.parentId : null;
    children.set(key, [...(children.get(key) ?? []), c]);
  }
  const byName = (a: Category, b: Category) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id);
  const build = (parent: string | null, seen: Set<string>): CategoryBranch[] =>
    [...(children.get(parent) ?? [])]
      .sort(byName)
      .filter((c) => !seen.has(c.id)) // a cycle would never end
      .map((c) => ({ category: c, children: build(c.id, new Set([...seen, c.id])) }));
  return build(null, new Set());
}

/** The category with its subcategories, in tree order; undefined for an unknown id. */
export function categoryBranch(categories: readonly Category[], id: string): CategoryBranch | undefined {
  const find = (branches: CategoryBranch[]): CategoryBranch | undefined => {
    for (const branch of branches) {
      const found = branch.category.id === id ? branch : find(branch.children);
      if (found) return found;
    }
    return undefined;
  };
  return find(categoryForest(categories));
}

/** Depth-first tree order: each category followed by its subcategories. */
export function categoryTree(categories: readonly Category[]): CategoryNode[] {
  const walk = (branches: CategoryBranch[], depth: number): CategoryNode[] =>
    branches.flatMap(({ category, children }) => [{ category, depth }, ...walk(children, depth + 1)]);
  return walk(categoryForest(categories), 0);
}

/** The branches whose name contains `text` (ignoring case), each with its ancestors and all its subcategories. */
export function narrowTree(branches: CategoryBranch[], text: string): CategoryBranch[] {
  const wanted = text.trim().toLocaleLowerCase();
  if (!wanted) return branches;
  return branches.flatMap(({ category, children }) => {
    if (category.name.toLocaleLowerCase().includes(wanted)) return [{ category, children }];
    const kept = narrowTree(children, text);
    return kept.length > 0 ? [{ category, children: kept }] : [];
  });
}

/** The categories from the top-level one down to the category itself; empty for an unknown id. */
export function categoryChain(categories: readonly Category[], id: string): Category[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const self = byId.get(id);
  if (!self) return [];
  return [...self.ancestorIds.map((a) => byId.get(a)).filter((c): c is Category => !!c), self];
}

/** "Hardware / Fasteners / Screws": the names from the top-level category down to the category itself. */
export function categoryPath(categories: readonly Category[], id: string): string {
  return categoryChain(categories, id).map((c) => c.name).join(' / ');
}
