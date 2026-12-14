// Bundle the benchmark into one plain Node file: bench/dist/cli.mjs.
import { build } from 'esbuild';

await build({
  bundle: true, platform: 'node', format: 'esm', target: 'node20', logLevel: 'warning',
  external: ['laz-perf'],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  entryPoints: ['bench/cli.ts'], outfile: 'bench/dist/cli.mjs',
});
