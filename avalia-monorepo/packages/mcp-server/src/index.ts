#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createAvaliaMcpServer } from './server.js';
import { WriteRateLimiter } from './rate-limit.js';

const writeRateLimiter = new WriteRateLimiter();

async function main(): Promise<void> {
  const server = createAvaliaMcpServer('stdio', writeRateLimiter);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('Erro fatal ao iniciar avalia-mcp-server:', err);
  process.exit(1);
});
