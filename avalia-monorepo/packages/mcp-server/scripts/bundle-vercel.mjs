import { build } from 'esbuild';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const mcpPkgRoot = resolve(__dirname, '..');
const entryPoint = resolve(mcpPkgRoot, 'api/mcp.ts');
const outfile = resolve(mcpPkgRoot, '../../apps/avalia-quiz/api/mcp.js');

await build({
  entryPoints: [entryPoint],
  outfile,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  external: ['firebase-admin', 'firebase-admin/*', 'node:*'],
  banner: {
    js: '// Bundle gerado automaticamente a partir de packages/mcp-server/api/mcp.ts',
  },
});

console.log(`Bundle MCP gerado em: ${outfile}`);
