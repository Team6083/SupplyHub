import { lazy, Suspense, type ComponentType } from 'react';
import { PageSkeleton } from './PageStates';

/** A page's code did not load: the network is gone, or a new deployment removed the old files. */
export class ChunkLoadError extends Error {
  constructor(cause: unknown) {
    super('page code did not load', { cause });
    this.name = 'ChunkLoadError';
  }
}

/**
 * A component whose code is fetched when it is first shown, with a skeleton in its place meanwhile. A failed fetch is
 * thrown as ChunkLoadError to the route's error element, which offers to reload the app (React keeps the failure, so
 * only a reload fetches again).
 */
export function lazyPage<P extends object = object>(load: () => Promise<ComponentType<P>>) {
  const Page = lazy(() =>
    load().then(
      (component) => ({ default: component as ComponentType<object> }),
      (cause: unknown) => {
        throw new ChunkLoadError(cause);
      },
    ),
  );
  return function LazyPage(props: P) {
    return (
      <Suspense fallback={<PageSkeleton />}>
        <Page {...props} />
      </Suspense>
    );
  };
}
