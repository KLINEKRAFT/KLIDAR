import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

// Vercel runs api/ functions as Node ES modules, which need file extensions on relative
// imports (type-only imports are erased and skipped). Walk each function's import graph and check every relative import ends in .js.
const root = join(__dirname, '../..');

function graph(entry: string): { file: string; spec: string }[] {
  const seen = new Set<string>(), bad: { file: string; spec: string }[] = [], queue = [entry];
  while (queue.length) {
    const f = queue.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    const src = readFileSync(join(root, f), 'utf8');
    for (const m of src.matchAll(/^(?:import|export)\s(?!type\s)[^;]*?from\s+'(\.{1,2}\/[^']+)'/gm)) {
      if (!m[1].endsWith('.js')) bad.push({ file: f, spec: m[1] });
      queue.push(join(dirname(f), m[1].replace(/\.js$/, '.ts')));
    }
  }
  return bad;
}

test.each(readdirSync(join(root, 'api')).filter((f) => f.endsWith('.ts')))('%s imports with .js extensions', (f) => {
  expect(graph(join('api', f))).toEqual([]);
});
