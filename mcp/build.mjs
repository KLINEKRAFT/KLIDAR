// Bundle the connector into two plain Node files: mcp/dist/server.mjs and mcp/dist/scan-worker.mjs.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const common = {
  bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'info',
  define: { __KLIDAR_VERSION__: JSON.stringify(version) },
  // laz-perf reads its .wasm from its own folder, so it stays in node_modules.
  external: ['laz-perf'],
  // Some dependencies still call require(); give the ESM bundle one.
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
};
await build({ ...common, entryPoints: { server: 'mcp/server.ts', 'scan-worker': 'mcp/scanWorker.ts' }, outdir: 'mcp/dist', outExtension: { '.js': '.mjs' } });
