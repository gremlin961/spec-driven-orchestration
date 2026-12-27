#!/usr/bin/env node
import { createSdoMcpServer, startStdioServer } from "./index.js";

const server = createSdoMcpServer();

try {
  await startStdioServer(server, process.stdin, process.stdout);
} catch (error) {
  const message =
    error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`sdo-mcp: ${message}\n`);
  process.exitCode = 1;
}
