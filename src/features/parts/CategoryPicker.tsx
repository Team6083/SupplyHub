import { Button, createTreeCollection, Field, Popover, Portal, TreeView } from '@chakra-ui/react';
import { useMemo, useState } from 'react';
import { LuChevronDown, LuChevronRight } from 'react-icons/lu';
import type { Category } from '../../api/partbook/generated/model';
import { categoryPath, categoryTree } from './categories';

interface Node {
  id: string;
  name: string;
  children?: Node[];
}

/** The categories as a tree (siblings by name), under an invisible root. */
function toNodes(categories: readonly Category[]): Node {
  const nodes = new Map<string, Node>();
  for (const { category } of categoryTree(categories)) nodes.set(category.id, { id: category.id, name: category.name });
  const root: Node = { id: '__root__', name: '', children: [] };
  for (const { category } of categoryTree(categories)) {
    const parent = category.parentId ? nodes.get(category.parentId) : undefined;
    const target = parent ?? root;
    (target.children ??= []).push(nodes.get(category.id)!);
  }
  return root;
}

interface Props {
  label: string;
  categories: readonly Category[];
  /** The chosen category's id, "" for none. */
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
  /** When set, a button clears the choice (filters). */
  clearLabel?: string;
  errorText?: string;
  helperText?: string;
  required?: boolean;
  disabled?: boolean;
  onBlur?: () => void;
}

/** Picks a category from the category tree: the field shows the chosen category's path and opens the tree. */
export function CategoryPicker({ label, categories, value, onChange, placeholder, clearLabel, errorText, helperText, required, disabled, onBlur }: Props) {
  const [open, setOpen] = useState(false);
  const collection = useMemo(
    () => createTreeCollection<Node>({ rootNode: toNodes(categories), nodeToValue: (n) => n.id, nodeToString: (n) => n.name, nodeToChildren: (n) => n.children ?? [] }),
    [categories],
  );
  const chosen = categories.find((c) => c.id === value);
  const pick = (id: string) => {
    onChange(id);
    setOpen(false);
  };
  return (
    <Field.Root invalid={!!errorText} required={required} disabled={disabled}>
      <Field.Label>
        {label}
        {required && <Field.RequiredIndicator />}
      </Field.Label>
      <Popover.Root open={open} onOpenChange={(e) => { setOpen(e.open); if (!e.open) onBlur?.(); }} positioning={{ placement: 'bottom-start' }} lazyMount>
        <Popover.Trigger asChild>
          <Button variant="outline" justifyContent="space-between" disabled={disabled} aria-label={label}>
            {chosen ? categoryPath(categories, chosen.id) : placeholder}
            <LuChevronDown />
          </Button>
        </Popover.Trigger>
        <Portal>
          <Popover.Positioner>
            <Popover.Content>
              <Popover.Body>
                {clearLabel && value && <Button variant="ghost" onClick={() => pick('')}>{clearLabel}</Button>}
                <TreeView.Root
                  collection={collection}
                  selectionMode="single"
                  selectedValue={value ? [value] : []}
                  defaultExpandedValue={chosen ? chosen.ancestorIds : []}
                  onSelectionChange={(e) => { if (e.selectedValue[0]) pick(e.selectedValue[0]); }}
                  aria-label={label}
                >
                  <TreeView.Tree>
                    <TreeView.Node<Node>
                      render={({ node }) => (
                        <TreeView.Item>
                          <TreeView.ItemText>{node.name}</TreeView.ItemText>
                        </TreeView.Item>
                      )}
                      renderBranch={({ node }) => (
                        <TreeView.BranchControl>
                          <TreeView.BranchIndicator><LuChevronRight /></TreeView.BranchIndicator>
                          <TreeView.BranchText>{node.name}</TreeView.BranchText>
                        </TreeView.BranchControl>
                      )}
                    />
                  </TreeView.Tree>
                </TreeView.Root>
              </Popover.Body>
            </Popover.Content>
          </Popover.Positioner>
        </Portal>
      </Popover.Root>
      {helperText && <Field.HelperText>{helperText}</Field.HelperText>}
      {errorText && <Field.ErrorText>{errorText}</Field.ErrorText>}
    </Field.Root>
  );
}
