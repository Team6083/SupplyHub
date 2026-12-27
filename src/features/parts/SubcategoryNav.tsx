import { Box } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import type { To } from 'react-router';
import type { Category } from '../../api/partbook/generated/model';
import { categoryBranch } from './categories';
import { CategoryButtons } from './CategoryButtons';

/** Links to the direct subcategories of the chosen category. Nothing without any. */
export function SubcategoryNav({ categories, selected, to }: { categories: readonly Category[]; selected: string; to: (id: string) => To }) {
  const { t } = useTranslation('parts');
  const branch = categoryBranch(categories, selected);
  if (!branch || branch.children.length === 0) return null;
  return (
    <Box as="nav" aria-label={t('categories.subcategories', { name: branch.category.name })}>
      <CategoryButtons categories={branch.children.map((c) => c.category)} to={to} />
    </Box>
  );
}
