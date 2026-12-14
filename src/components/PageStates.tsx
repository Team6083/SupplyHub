import { Skeleton, Stack } from '@chakra-ui/react';

/** First load of a page: a header line and a content block. */
export function PageSkeleton() {
  return (
    <Stack gap="4">
      <Skeleton h="8" w="64" maxW="full" />
      <Skeleton h="40" rounded="l3" />
    </Stack>
  );
}

/** First load of a list: rows in the shape of a table. */
export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <Stack gap="2" borderWidth="1px" rounded="l3" p="3">
      <Skeleton h="5" w="40%" />
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} h="8" />)}
    </Stack>
  );
}
