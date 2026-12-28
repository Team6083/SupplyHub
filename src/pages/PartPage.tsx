import { Flex, Stack } from '@chakra-ui/react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { useGetPart } from '../api/partbook/generated/endpoints';
import { BackendSection } from '../auth/BackendSection';
import { PageSkeleton } from '../components/PageStates';
import { NoCatalogAccess } from '../features/catalog/NoCatalogAccess';
import { ManufacturerPartsSection, SupplierPartsSection } from '../features/parts/PartLinks';
import { PartParameters } from '../features/parts/PartParameters';
import { PartSummary } from '../features/parts/PartSummary';
import { PartVariants } from '../features/parts/PartVariants';
import { LoadError } from './NotFound';

/**
 * One part (/parts/:id). The part itself is the page's primary data (denied: the whole page says so); everything the
 * backends know about it is a section below, each hidden when its backend denies the user. Later sections (stock,
 * purchasing history) are added here.
 */
export function PartPage() {
  const { id = '' } = useParams();
  const q = useGetPart(id, { query: { enabled: !!id } });
  const [parameterEditorOpen, setParameterEditorOpen] = useState(false);

  if (q.isPending) return <PageSkeleton />;
  if (q.error || !q.data) return <LoadError error={q.error} noAccess={<NoCatalogAccess />} />;
  const part = q.data;
  const reload = async () => (await q.refetch()).data;

  return (
    <Stack gap="6">
      <PartSummary key={part.id} part={part} reload={reload} parameterEditorOpen={parameterEditorOpen} />
      <BackendSection service="partbook">
        <PartParameters part={part} reload={reload} onEditingChange={setParameterEditorOpen} />
        {part.isTemplate && <PartVariants part={part} />}
        {/* On a template part without any of either, the two add buttons sit side by side. */}
        <Flex wrap="wrap" gap="6" _empty={{ display: 'none' }}>
          <ManufacturerPartsSection part={part} />
          <SupplierPartsSection part={part} />
        </Flex>
      </BackendSection>
    </Stack>
  );
}
