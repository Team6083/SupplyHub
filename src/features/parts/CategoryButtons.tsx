import { Button, HStack, type ButtonProps } from '@chakra-ui/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { To } from 'react-router';
import type { Category } from '../../api/partbook/generated/model';
import { RouteButton } from '../../components/RouteLinks';

/** Categories shown before "Show more"; one more than this is shown too, rather than hiding it alone. */
const SHOWN = 8;

/** A long name wraps inside its button instead of running off a phone screen. */
const WRAP: ButtonProps = { h: 'auto', minH: '9', maxW: 'full', py: '1', whiteSpace: 'normal', overflowWrap: 'anywhere', textAlign: 'start' };

/** A wrapping row of links to categories, the first ones only until "Show more"; `children` end the row. */
export function CategoryButtons({ categories, to, children }: { categories: readonly Category[]; to: (id: string) => To; children?: ReactNode }) {
  const { t } = useTranslation('parts');
  const [expanded, setExpanded] = useState(false);
  const collapsible = categories.length > SHOWN + 1;
  const shown = collapsible && !expanded ? categories.slice(0, SHOWN) : categories;
  return (
    <HStack gap="2" wrap="wrap">
      {shown.map((c) => (
        <RouteButton key={c.id} variant="outline" {...WRAP} to={to(c.id)}>{c.name}</RouteButton>
      ))}
      {collapsible && (
        <Button size="sm" variant="ghost" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
          {expanded ? t('home.showLess') : t('home.showMore')}
        </Button>
      )}
      {children}
    </HStack>
  );
}
