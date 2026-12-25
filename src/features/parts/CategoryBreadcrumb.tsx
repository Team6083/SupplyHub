import { Breadcrumb } from '@chakra-ui/react';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, type To } from 'react-router';
import type { Category } from '../../api/partbook/generated/model';
import { categoryChain } from './categories';

interface Props {
  categories: readonly Category[];
  selected: string;
  to: (id: string) => To;
  /** The category of one part rather than the place in the list: every category is a link, and there is no "All categories". */
  ofPart?: boolean;
}

/** The path of a category. In the list it starts at "All categories" (`to('')`) and ends at the chosen one. Nothing without a known category. */
export function CategoryBreadcrumb({ categories, selected, to, ofPart = false }: Props) {
  const { t } = useTranslation('parts');
  const chain = categoryChain(categories, selected);
  if (chain.length === 0) return null;
  return (
    <Breadcrumb.Root size="sm" variant={ofPart ? 'underline' : undefined} aria-label={t('categories.path')}>
      <Breadcrumb.List flexWrap="wrap">
        {!ofPart && (
          <>
            <Breadcrumb.Item>
              <Breadcrumb.Link asChild><Link to={to('')}>{t('filters.allCategories')}</Link></Breadcrumb.Link>
            </Breadcrumb.Item>
            <Breadcrumb.Separator />
          </>
        )}
        {chain.map((c, i) => (
          <Fragment key={c.id}>
            {i > 0 && <Breadcrumb.Separator />}
            <Breadcrumb.Item overflowWrap="anywhere">
              {c.id === selected && !ofPart ? (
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
