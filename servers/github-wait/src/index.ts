#!/usr/bin/env node
import { writeStderr } from "@melodic-software/mcp-skills/sdk";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { createGitHubWaitServer } from "./server.ts";

try {
  await createGitHubWaitServer().connect(new StdioServerTransport());
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  writeStderr(`github-wait-mcp failed to start: ${message}`);
  process.exitCode = 1;
}
