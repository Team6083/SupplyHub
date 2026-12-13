export interface ServiceEntry {
  configKey: string;
  repo: string;
}
export const SERVICES: Record<string, ServiceEntry>;
export function openapiUrl(
  service: string,
  pkgConfig: Record<string, unknown> | undefined,
  services?: Record<string, ServiceEntry>,
): { url: string; sha: string; repo: string };
export function outputPath(service: string): string;
export function fetchOpenapi(service: string, root: string, fetchImpl?: typeof fetch): Promise<string>;
