// Downloads each backend's api/openapi.yaml at the commit pinned in package.json (`config.<service>Openapi`, a full
// commit SHA on the backend's main branch) to .generated/<service>-openapi.yaml. `npm run gen:api` then generates the
// typed client from it. Neither the download nor the generated code is committed.
// To add a backend: add a row to SERVICES and a `config.<service>Openapi` pin in package.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** service name -> the key of its pin in package.json `config` and the GitHub repository that owns the contract. */
export const SERVICES = {
  partbook: { configKey: 'partbookOpenapi', repo: 'Team6083/partbook' },
  procurementHub: { configKey: 'procurementHubOpenapi', repo: 'Team6083/procurement-hub' },
  scantally: { configKey: 'scantallyOpenapi', repo: 'Team6083/ScanTally' },
};

const SHA = /^[0-9a-f]{40}$/;

/** The raw URL of a service's openapi.yaml at its pinned commit; throws when the pin is missing or not a full SHA. */
export function openapiUrl(service, pkgConfig, services = SERVICES) {
  const entry = services[service];
  if (!entry) throw new Error(`unknown service "${service}" (known: ${Object.keys(services).join(', ')})`);
  const sha = pkgConfig?.[entry.configKey];
  if (typeof sha !== 'string' || !SHA.test(sha)) {
    throw new Error(`package.json config.${entry.configKey} must be a full 40-character commit SHA, got ${JSON.stringify(sha)}`);
  }
  return { url: `https://raw.githubusercontent.com/${entry.repo}/${sha}/api/openapi.yaml`, sha, repo: entry.repo };
}

/** Where the download of a service is written, relative to the repository root. */
export const outputPath = (service) => path.join('.generated', `${service}-openapi.yaml`);

/** Downloads one service's openapi.yaml; `fetchImpl` is injectable for tests. */
export async function fetchOpenapi(service, root, fetchImpl = fetch) {
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const { url, sha, repo } = openapiUrl(service, pkg.config);
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  const out = path.join(root, outputPath(service));
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, await res.text());
  return `wrote ${outputPath(service)} from ${repo}@${sha.slice(0, 12)}`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const services = process.argv.slice(2);
  try {
    for (const service of services.length > 0 ? services : Object.keys(SERVICES)) {
      console.log(`fetch-openapi: ${await fetchOpenapi(service, root)}`);
    }
  } catch (e) {
    console.error(`fetch-openapi: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
