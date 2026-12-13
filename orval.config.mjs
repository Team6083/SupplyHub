// Generates React Query hooks, request functions and models for each backend API the app talks to, one target per
// service, each with its own output directory and mutator:
//   partbook  .generated/partbook-openapi.yaml  → src/api/partbook/generated
//             (downloaded at the pinned commit by scripts/fetch-openapi.mjs)
// Run through `npm run gen:api` (also on npm install, dev and build); the output is not committed.
const shared = {
  client: 'react-query',
  httpClient: 'fetch',
  mode: 'split',
  headers: true,
  clean: true,
};

export default {
  partbook: {
    input: './.generated/partbook-openapi.yaml',
    output: {
      ...shared,
      target: './src/api/partbook/generated/endpoints.ts',
      schemas: './src/api/partbook/generated/model',
      // Prefixes every URL and query key, so the keys of one backend (e.g. /me) never collide with another backend's in
      // the shared query cache; partbookFetch removes the prefix before sending.
      baseUrl: '/partbook',
      override: {
        query: {
          version: 5,
          // Lists with a cursor also get a use…Infinite hook; pass cursorPages (src/api/cursorPages.ts) as its options.
          useInfinite: true,
          useInfiniteQueryParam: 'cursor',
        },
        // Every request goes through the partbook API client (shared token and renewal, ApiError for failures).
        mutator: { path: './src/api/partbook/mutator.ts', name: 'partbookFetch' },
        fetch: { includeHttpResponseReturnType: false },
      },
    },
  },
};
