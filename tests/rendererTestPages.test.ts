import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { IPC_CHANNELS } from '../src/shared/ipc-channels';

const RENDERER_DIR = path.resolve(process.cwd(), 'src', 'renderer');
const PRELOAD_FILE = path.resolve(process.cwd(), 'src', 'preload', 'preload.ts');

const HTML_PAGES = [
  'index.html',
  'reference.html',
  'finance.html',
  'transfers.html',
  'operations.html',
  'system.html'
];

const JS_SCRIPTS = [
  'shared.js',
  'pages/auth.js',
  'pages/reference.js',
  'pages/finance.js',
  'pages/transfers.js',
  'pages/operations.js',
  'pages/system.js'
];

function parsePreloadApiMethods(preloadSource: string): Set<string> {
  const methods = new Set<string>();
  const startIdx = preloadSource.indexOf('const api = {');
  if (startIdx === -1) {
    throw new Error('Could not find api object in preload.ts');
  }

  let depth = 0;
  let i = preloadSource.indexOf('{', startIdx);
  let currentNs: string | null = null;
  let nsStart = -1;

  for (; i < preloadSource.length; i += 1) {
    const ch = preloadSource[i];
    if (ch === '{') {
      depth += 1;
      if (depth === 2) {
        const before = preloadSource.slice(Math.max(0, i - 60), i);
        const m = before.match(/(\w+)\s*:\s*$/);
        currentNs = m?.[1] ?? null;
        nsStart = i + 1;
      }
    } else if (ch === '}') {
      if (depth === 2 && currentNs && nsStart !== -1) {
        const body = preloadSource.slice(nsStart, i);
        const lines = body.split('\n');
        for (const line of lines) {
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

describe('Renderer unstyled IPC test pages', () => {
  it('contains all expected HTML pages and JS scripts', () => {
    for (const file of [...HTML_PAGES, ...JS_SCRIPTS]) {
      expect(fs.existsSync(path.join(RENDERER_DIR, file)), `missing ${file}`).toBe(true);
    }
  });

  it('enforces strict CSP safety with zero inline scripts or inline event handlers', () => {
    for (const page of HTML_PAGES) {
      const html = fs.readFileSync(path.join(RENDERER_DIR, page), 'utf8');
      expect(html).toContain('Content-Security-Policy');
      expect(html).toContain("script-src 'self'");

      // No inline <script> bodies
      const scriptTags = html.match(/<script\b[^>]*>([\s\S]*?)<\/script>/gi) ?? [];
      for (const tag of scriptTags) {
        const hasSrc = /\bsrc\s*=/i.test(tag);
        expect(hasSrc, `${page} contains inline script tag: ${tag}`).toBe(true);
        const bodyMatch = tag.match(/<script\b[^>]*>([\s\S]*?)<\/script>/i);
        expect((bodyMatch?.[1] ?? '').trim(), `${page} has non-empty external script tag`).toBe('');
      }

      // No inline on* event attributes
      expect(/\bon[a-z]+\s*=/i.test(html), `${page} contains inline event handler`).toBe(false);
    }
  });

  it('references only valid window.api.<namespace>.<method> calls defined in preload.ts', () => {
    const preloadSource = fs.readFileSync(PRELOAD_FILE, 'utf8');
    const validMethods = parsePreloadApiMethods(preloadSource);
    expect(validMethods.size).toBeGreaterThan(40);

    const callRegex = /window\.api\.(\w+)\.(\w+)/g;
    let totalRefs = 0;

    for (const script of JS_SCRIPTS) {
      const code = fs.readFileSync(path.join(RENDERER_DIR, script), 'utf8');
      let match: RegExpExecArray | null;
      while ((match = callRegex.exec(code)) !== null) {
        const ref = `${match[1]}.${match[2]}`;
        totalRefs += 1;
        expect(validMethods.has(ref), `${script} calls unknown IPC method window.api.${ref}`).toBe(true);
      }
    }

    expect(totalRefs).toBeGreaterThan(40);
  });

  it('keeps preload.ts sandbox-safe with zero local runtime imports and valid IPC channel literals', () => {
    const preloadSource = fs.readFileSync(PRELOAD_FILE, 'utf8');

    // Only 'electron' is allowed as a runtime import
    const runtimeImportRegex = /^\s*import\s+(?!type\b).*?\s+from\s+['"]([^'"]+)['"]/gm;
    const runtimeImports: string[] = [];
    let impMatch: RegExpExecArray | null;
    while ((impMatch = runtimeImportRegex.exec(preloadSource)) !== null) {
      if (impMatch[1]) runtimeImports.push(impMatch[1]);
    }
    expect(runtimeImports).toEqual(['electron']);

    // Every invoke('...') literal must exist in IPC_CHANNELS
    const validChannels = new Set<string>(Object.values(IPC_CHANNELS));
    const invokeRegex = /invoke\(\s*['"]([^'"]+)['"]/g;
    let invMatch: RegExpExecArray | null;
    let count = 0;
    while ((invMatch = invokeRegex.exec(preloadSource)) !== null) {
      const ch = invMatch[1] ?? '';
      count += 1;
      expect(validChannels.has(ch), `preload.ts uses unknown channel ${ch}`).toBe(true);
    }
    expect(count).toBeGreaterThan(40);
  });
});
