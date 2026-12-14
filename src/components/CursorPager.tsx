import { ButtonGroup, HStack, IconButton, Text } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import { LuChevronLeft, LuChevronRight } from 'react-icons/lu';

interface Props {
  /** 1-based number of the page shown. */
  page: number;
  hasNext: boolean;
  /** The next page (or the previous one) is being fetched. */
  loading?: boolean;
  onPrevious: () => void;
  onNext: () => void;
}

/**
 * The pager of a list that pages by cursor: previous and next only, since the total and the other pages' cursors are
 * not known. It looks like the pager of DataTable and goes under the table; a single page shows none.
 */
export function CursorPager({ page, hasNext, loading, onPrevious, onNext }: Props) {
  const { t } = useTranslation();
  if (page === 1 && !hasNext) return null;
  return (
    <HStack justify="end" role="navigation" aria-label={t('pager.label')}>
      <ButtonGroup variant="ghost" attached={false}>
        <IconButton size="sm" aria-label={t('pager.previous')} disabled={page === 1 || loading} onClick={onPrevious}><LuChevronLeft /></IconButton>
        <Text textStyle="sm" alignSelf="center" px="2" fontVariantNumeric="tabular-nums" aria-live="polite">{t('pager.page', { page })}</Text>
        <IconButton size="sm" aria-label={t('pager.next')} disabled={!hasNext || loading} onClick={onNext}><LuChevronRight /></IconButton>
      </ButtonGroup>
    </HStack>
  );
}
