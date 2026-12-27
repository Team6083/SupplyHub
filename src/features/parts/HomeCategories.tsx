import { Button, Heading, HStack, Skeleton, Stack, type ButtonProps } from '@chakra-ui/react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackendSection } from '../../auth/BackendSection';
import { isNoAccess } from '../../auth/useAccess';
import { ErrorAlert } from '../../components/ErrorAlert';
import { RouteButton } from '../../components/RouteLinks';
import { paths } from '../../paths';
import { useCategories } from '../catalog/reference';
import { categoryForest } from './categories';
import { emptyFilters, partListPath } from './partFilters';

/** Categories shown before "Show more"; one more than this is shown too, rather than hiding it alone. */
const SHOWN = 8;

/** A long name wraps inside its button instead of running off a phone screen. */
const WRAP: ButtonProps = { h: 'auto', minH: '9', maxW: 'full', py: '1', whiteSpace: 'normal', overflowWrap: 'anywhere', textAlign: 'start' };

const skeleton = <Skeleton h="9" />;

function Categories() {
  const { t } = useTranslation('parts');
  const { t: common } = useTranslation();
  const { categories, data, isPending, error, refetch } = useCategories();
  const [expanded, setExpanded] = useState(false);
  const titleId = useId();

  if (isPending) return skeleton;
  if (!data) {
    if (isNoAccess(error)) return null;
    return (
      <Stack gap="3">
        <ErrorAlert error={error} />
        <Button size="sm" variant="outline" alignSelf="start" onClick={() => void refetch()}>{common('actions.retry')}</Button>
      </Stack>
    );
  }

  // The top level of the category tree, in its order.
  const top = categoryForest(categories).map((b) => b.category);
  if (top.length === 0) return null;
  const collapsible = top.length > SHOWN + 1;
  const shown = collapsible && !expanded ? top.slice(0, SHOWN) : top;

  return (
    <Stack as="nav" aria-labelledby={titleId} gap="2">
      <Heading as="h2" id={titleId} textStyle="sm">{t('home.categories')}</Heading>
      <HStack gap="2" wrap="wrap">
        {shown.map((c) => (
          <RouteButton key={c.id} variant="outline" {...WRAP} to={partListPath({ ...emptyFilters, categoryId: c.id })}>{c.name}</RouteButton>
        ))}
        {collapsible && (
          <Button size="sm" variant="ghost" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
            {expanded ? t('home.showLess') : t('home.showMore')}
          </Button>
        )}
        <RouteButton variant="ghost" color="fg.muted" to={paths.parts}>{t('home.allParts')}</RouteButton>
      </HStack>
    </Stack>
  );
}

/** The home page's way into the part list for someone who does not know a part's name: one link per top-level category. */
export function HomeCategories() {
  return (
    <BackendSection service="partbook" pending={skeleton}>
      <Categories />
    </BackendSection>
  );
}
