import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vitest/config';
import { resolveCommitStrict } from './scripts/commit.mjs';

const TEST_COMMIT = '0123456789abcdef0123456789abcdef01234567';

/** Writes /version.json next to index.html: the commit and build time the running SPA compares itself with. */
function versionFile(commit: string, builtAt: string): Plugin {
  return {
    name: 'version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ commit, builtAt }) + '\n' });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  // The dev server has no build to identify, so the footer shows "dev" (an "unknown" commit); tests get a fixed SHA
  // so they do not depend on a git checkout. Production builds (vite build, NODE_ENV=production, CI) fail when no
  // commit can be determined.
  const commit = process.env.VITEST
    ? TEST_COMMIT
    : command === 'build'
      ? resolveCommitStrict(process.env, undefined, mode === 'production')
      : 'unknown';
  const builtAt = new Date().toISOString();
  return {
    // Only for deployments under a sub-path, e.g. VITE_BASE_PATH=/app/.
    base: process.env.VITE_BASE_PATH || '/',
    plugins: [react(), versionFile(commit, builtAt)],
    define: {
      __APP_COMMIT__: JSON.stringify(commit),
      __APP_BUILT_AT__: JSON.stringify(builtAt),
    },
    build: {
      chunkSizeWarningLimit: 1300,
    },
    test: {
      environment: 'jsdom',
      globals: false,
      include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts'],
      setupFiles: ['src/test/setup.ts'],
    },
  };
});
