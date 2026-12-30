#!/usr/bin/env node
import { runCli } from "./cli.ts";
import { isDeleteEnabledFromEnv, isDispatchEnabledFromEnv } from "./config.ts";

process.exitCode = await runCli(process.argv.slice(2), {
  allowDispatch: isDispatchEnabledFromEnv(process.env),
  allowDelete: isDeleteEnabledFromEnv(process.env),
});
