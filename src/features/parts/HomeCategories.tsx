import { Button, Heading, Skeleton, Stack } from '@chakra-ui/react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { BackendSection } from '../../auth/BackendSection';
import { isNoAccess } from '../../auth/useAccess';
import { ErrorAlert } from '../../components/ErrorAlert';
import { RouteButton } from '../../components/RouteLinks';
import { paths } from '../../paths';
import { useCategories } from '../catalog/reference';
import { categoryForest } from './categories';
import { CategoryButtons } from './CategoryButtons';
import { emptyFilters, partListPath } from './partFilters';

const skeleton = <Skeleton h="9" />;

function Categories() {
  const { t } = useTranslation('parts');
  const { t: common } = useTranslation();
  const { categories, data, isPending, error, refetch } = useCategories();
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

  return (
    <Stack as="nav" aria-labelledby={titleId} gap="2">
      <Heading as="h2" id={titleId} textStyle="sm">{t('home.categories')}</Heading>
      <CategoryButtons categories={top} to={(id) => partListPath({ ...emptyFilters, categoryId: id })}>
        <RouteButton variant="ghost" color="fg.muted" to={paths.parts}>{t('home.allParts')}</RouteButton>
      </CategoryButtons>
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
