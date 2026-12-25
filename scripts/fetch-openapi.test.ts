import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchOpenapi, openapiUrl, outputPath, SERVICES } from './fetch-openapi.mjs';

const SHA = 'f97c8289ae777c551e0d3e595151e2b6b02a0ee2';

describe('openapiUrl', () => {
  it('builds the raw URL at the pinned commit', () => {
    expect(openapiUrl('partbook', { partbookOpenapi: SHA }).url).toBe(
      `https://raw.githubusercontent.com/${SERVICES.partbook!.repo}/${SHA}/api/openapi.yaml`,
    );
  });
  it.each([undefined, '', 'main', SHA.slice(0, 12), SHA.toUpperCase(), { repo: 'x', ref: SHA }, 42])('rejects the pin %j', (pin) => {
    expect(() => openapiUrl('partbook', { partbookOpenapi: pin })).toThrow(/40-character commit SHA/);
  });
  it('rejects an unknown service', () => {
    expect(() => openapiUrl('nope', {})).toThrow(/unknown service "nope"/);
  });
  it('reads the pin through the service table, so a new backend is one row', () => {
    const table = { other: { configKey: 'otherOpenapi', repo: 'Example/other' } };
    expect(openapiUrl('other', { otherOpenapi: SHA }, table).url).toContain('Example/other');
  });
  it('is a single table whose paths are git-ignored by name', () => {
    expect(Object.keys(SERVICES)).toEqual(['partbook', 'procurementHub', 'scantally']);
    expect(outputPath('partbook')).toBe(path.join('.generated', 'partbook-openapi.yaml'));
  });
});

describe('fetchOpenapi', () => {
  let root = '';
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const project = (pin: unknown) => {
    root = mkdtempSync(path.join(tmpdir(), 'fetch-openapi-'));
    mkdirSync(root, { recursive: true });
    writeFileSync(path.join(root, 'package.json'), JSON.stringify({ config: { partbookOpenapi: pin } }));
  };

  it('writes the download under .generated', async () => {
    project(SHA);
    const fetchImpl = vi.fn(async () => new Response('openapi: 3.0.3\n'));
    const msg = await fetchOpenapi('partbook', root, fetchImpl as unknown as typeof fetch);
    expect(fetchImpl).toHaveBeenCalledWith(expect.stringContaining(SHA));
    expect(readFileSync(path.join(root, '.generated', 'partbook-openapi.yaml'), 'utf8')).toBe('openapi: 3.0.3\n');
    expect(msg).toContain(SHA.slice(0, 12));
  });
  it('fails on an HTTP error and writes nothing', async () => {
    project(SHA);
    const fetchImpl = vi.fn(async () => new Response('', { status: 404 }));
    await expect(fetchOpenapi('partbook', root, fetchImpl as unknown as typeof fetch)).rejects.toThrow(/404/);
    expect(() => readFileSync(path.join(root, '.generated', 'partbook-openapi.yaml'))).toThrow();
  });
  it('fails before any request when the pin is not a SHA', async () => {
    project('main');
    const fetchImpl = vi.fn();
    await expect(fetchOpenapi('partbook', root, fetchImpl as unknown as typeof fetch)).rejects.toThrow(/commit SHA/);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
