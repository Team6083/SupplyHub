import { Breadcrumb } from '@chakra-ui/react';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, type To } from 'react-router';
import type { Category } from '../../api/partbook/generated/model';
import { categoryChain } from './categories';

/** The path of the chosen category; each ancestor leads to itself. Nothing without a known category. */
export function CategoryBreadcrumb({ categories, selected, to }: { categories: readonly Category[]; selected: string; to: (id: string) => To }) {
  const { t } = useTranslation('parts');
  const chain = categoryChain(categories, selected);
  if (chain.length === 0) return null;
  return (
    <Breadcrumb.Root size="sm" aria-label={t('categories.path')}>
      <Breadcrumb.List flexWrap="wrap">
        {chain.map((c, i) => (
          <Fragment key={c.id}>
            {i > 0 && <Breadcrumb.Separator />}
            <Breadcrumb.Item overflowWrap="anywhere">
              {c.id === selected ? (
                <Breadcrumb.CurrentLink>{c.name}</Breadcrumb.CurrentLink>
              ) : (
                <Breadcrumb.Link asChild><Link to={to(c.id)}>{c.name}</Link></Breadcrumb.Link>
              )}
            </Breadcrumb.Item>
          </Fragment>
        ))}
      </Breadcrumb.List>
    </Breadcrumb.Root>
  );
}
