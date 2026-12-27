import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const PRELOAD_FILE = path.resolve(process.cwd(), 'src', 'preload', 'preload.ts');
const API_SERVICE_FILE = path.resolve(process.cwd(), 'renderer', 'src', 'services', 'api.ts');
const API_TYPES_FILE = path.resolve(process.cwd(), 'renderer', 'src', 'types', 'api.ts');

function parseObjectMethods(source: string, marker: string): Set<string> {
  const methods = new Set<string>();
  const startIdx = source.indexOf(marker);
  if (startIdx === -1) {
    throw new Error(`Could not find marker "${marker}"`);
  }

  let depth = 0;
  let i = source.indexOf('{', startIdx);
  let currentNs: string | null = null;
  let nsStart = -1;

  for (; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') {
      depth += 1;
      if (depth === 2) {
        const before = source.slice(Math.max(0, i - 60), i);
        const m = before.match(/(\w+)\s*:\s*$/);
        currentNs = m?.[1] ?? null;
        nsStart = i + 1;
      }
    } else if (ch === '}') {
      if (depth === 2 && currentNs && nsStart !== -1) {
        const body = source.slice(nsStart, i);
        for (const line of body.split('\n')) {
          const fnMatch = line.match(/^\s{4}(\w+)\s*:\s*\(/);
          if (fnMatch?.[1]) {
            methods.add(`${currentNs}.${fnMatch[1]}`);
          }
        }
        currentNs = null;
        nsStart = -1;
      }
      depth -= 1;
      if (depth === 0) break;
    }
  }
  return methods;
}

describe('Frontend IPC coverage', () => {
  it('exposes every preload window.api method in renderer/src/types/api.ts and renderer/src/services/api.ts', () => {
    const preloadSource = fs.readFileSync(PRELOAD_FILE, 'utf8');
    const typesSource = fs.readFileSync(API_TYPES_FILE, 'utf8');
    const serviceSource = fs.readFileSync(API_SERVICE_FILE, 'utf8');

    const preloadMethods = parseObjectMethods(preloadSource, 'const api = {');
    const typeMethods = parseObjectMethods(typesSource, 'export interface WindowMoneyLinkApi {');
    const serviceMethods = parseObjectMethods(serviceSource, 'export const api = {');

    expect(preloadMethods.size).toBeGreaterThan(60);

    const missingInTypes = [...preloadMethods].filter((m) => !typeMethods.has(m));
    const missingInService = [...preloadMethods].filter((m) => !serviceMethods.has(m));

    expect(missingInTypes, `Missing in WindowMoneyLinkApi: ${missingInTypes.join(', ')}`).toEqual([]);
    expect(missingInService, `Missing in renderer api wrapper: ${missingInService.join(', ')}`).toEqual([]);
  });
});
