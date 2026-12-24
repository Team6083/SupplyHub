import { Box, HStack, IconButton, Input, Link as ChakraLink, Skeleton, Stack, Text } from '@chakra-ui/react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuChevronDown, LuChevronRight } from 'react-icons/lu';
import { Link, type To } from 'react-router';
import { ErrorAlert } from '../../components/ErrorAlert';
import { useCategories } from '../catalog/reference';
import { categoryChain, categoryForest, narrowTree, type CategoryBranch } from './categories';

export interface CategoryNavProps {
  /** The chosen category's id, "" for all of them. */
  selected: string;
  /** Where choosing a category ("" for all) leads. */
  to: (id: string) => To;
  /** A category was chosen. */
  onChoose?: () => void;
}

interface BranchProps extends CategoryNavProps {
  branch: CategoryBranch;
  expanded: ReadonlySet<string>;
  onToggle: (id: string) => void;
  /** The tree is narrowed: every branch is open. */
  narrowed: boolean;
}

function CategoryLink({ id, name, selected, to, onChoose }: CategoryNavProps & { id: string; name: string }) {
  const current = selected === id;
  return (
    <ChakraLink
      asChild flex="1" minW="0" px="2" py="1" rounded="l2" textStyle="sm" overflowWrap="anywhere"
      fontWeight={current ? 'semibold' : undefined} bg={current ? 'bg.emphasized' : undefined} _hover={{ textDecoration: 'none', bg: current ? 'bg.emphasized' : 'bg.muted' }}
    >
      <Link to={to(id)} title={name} aria-current={current ? 'page' : undefined} onClick={onChoose}>{name}</Link>
    </ChakraLink>
  );
}

function Branch({ branch, ...rest }: BranchProps) {
  const { t } = useTranslation('parts');
  const { category, children } = branch;
  const { expanded, onToggle, narrowed } = rest;
  const open = narrowed || expanded.has(category.id);
  return (
    <Box as="li">
      <HStack gap="1" align="start">
        {children.length > 0 && !narrowed ? (
          <IconButton size="2xs" variant="ghost" mt="0.5" aria-expanded={open} aria-label={t('categories.subcategories', { name: category.name })} onClick={() => onToggle(category.id)}>
            {open ? <LuChevronDown /> : <LuChevronRight />}
          </IconButton>
        ) : <Box w="6" flexShrink={0} />}
        <CategoryLink id={category.id} name={category.name} selected={rest.selected} to={rest.to} onChoose={rest.onChoose} />
      </HStack>
      {children.length > 0 && open && (
        <Box as="ul" listStyleType="none" ps="4">
          {children.map((c) => <Branch key={c.category.id} {...rest} branch={c} />)}
        </Box>
      )}
    </Box>
  );
}

/** The category navigation: "All categories", then the tree with a box that narrows it by name. */
export function CategoryTree(props: CategoryNavProps) {
  const { t } = useTranslation('parts');
  const { t: common } = useTranslation();
  const { categories, isPending, error } = useCategories();
  const forest = useMemo(() => categoryForest(categories), [categories]);
  const [text, setText] = useState('');
  const narrowed = text.trim() !== '';
  const shown = useMemo(() => narrowTree(forest, text), [forest, text]);

  // The ancestors of the chosen category open when it is chosen (or first known); they can be closed again afterwards.
  const ancestors = categoryChain(categories, props.selected).slice(0, -1).map((c) => c.id);
  const key = `${props.selected}:${ancestors.join()}`;
  const [state, setState] = useState(() => ({ key, expanded: new Set(ancestors) }));
  if (state.key !== key) setState({ key, expanded: new Set([...state.expanded, ...ancestors]) });
  const toggle = (id: string) => setState((s) => {
    const next = new Set(s.expanded);
    if (!next.delete(id)) next.add(id);
    return { ...s, expanded: next };
  });

  return (
    <Stack as="nav" aria-label={t('categories.title')} gap="2" minH="0" flex="1">
      <Input size="sm" type="search" flexShrink={0} value={text} onChange={(e) => setText(e.currentTarget.value)} placeholder={t('categories.search')} aria-label={t('categories.search')} />
      <Stack gap="1" overflowY="auto" minH="0" p="0.5">
        <HStack gap="1">
          <Box w="6" flexShrink={0} />
          <CategoryLink id="" name={t('filters.allCategories')} {...props} />
        </HStack>
        {isPending && <Stack gap="2" data-testid="categories-loading">{[0, 1, 2].map((i) => <Skeleton key={i} h="6" />)}</Stack>}
        {error && <ErrorAlert error={error} />}
        {shown.length > 0 && (
          <Box as="ul" listStyleType="none">
            {shown.map((b) => <Branch key={b.category.id} {...props} branch={b} expanded={state.expanded} onToggle={toggle} narrowed={narrowed} />)}
          </Box>
        )}
        {narrowed && !isPending && shown.length === 0 && <Text role="status" textStyle="sm" color="fg.muted" px="2">{common('noMatches')}</Text>}
      </Stack>
    </Stack>
  );
}
