// Generates React Query hooks, request functions and models for each backend API the app talks to, one target per
// service, each with its own output directory and mutator:
//   partbook  .generated/partbook-openapi.yaml  → src/api/partbook/generated
//   procurementHub  .generated/procurementHub-openapi.yaml  → src/api/procurementHub/generated
//   scantally  .generated/scantally-openapi.yaml  → src/api/scantally/generated
//             (each downloaded at its pinned commit by scripts/fetch-openapi.mjs)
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
        },
        // Every request goes through the partbook API client (shared token and renewal, ApiError for failures).
        mutator: { path: './src/api/partbook/mutator.ts', name: 'partbookFetch' },
        fetch: { includeHttpResponseReturnType: false },
      },
    },
  },
  procurementHub: {
    input: './.generated/procurementHub-openapi.yaml',
    output: {
      ...shared,
      target: './src/api/procurementHub/generated/endpoints.ts',
      schemas: './src/api/procurementHub/generated/model',
      // As for partbook: a prefix of its own for every URL and query key, removed by procurementHubFetch.
      baseUrl: '/procurementHub',
      override: {
        query: {
          version: 5,
        },
        mutator: { path: './src/api/procurementHub/mutator.ts', name: 'procurementHubFetch' },
        fetch: { includeHttpResponseReturnType: false },
      },
    },
  },
  scantally: {
    input: './.generated/scantally-openapi.yaml',
    output: {
      ...shared,
      target: './src/api/scantally/generated/endpoints.ts',
      schemas: './src/api/scantally/generated/model',
      // As for partbook: a prefix of its own for every URL and query key, removed by scantallyFetch.
      baseUrl: '/scantally',
      override: {
        query: {
          version: 5,
        },
        mutator: { path: './src/api/scantally/mutator.ts', name: 'scantallyFetch' },
        fetch: { includeHttpResponseReturnType: false },
      },
    },
  },
};
