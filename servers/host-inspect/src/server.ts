import { fileURLToPath } from "node:url";

import { createStdioDescriptor, type ServerDescriptor } from "@melodic-software/harness-registrar";
import type { SkillCatalog } from "@melodic-software/mcp-skills";
import { createMcpServerWithSkills } from "@melodic-software/mcp-skills/sdk";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

import type {
  ConfigEnvPort,
  ConfigFsPort,
  ResolvedHostInspectConfig,
} from "./core/config-types.ts";
import { loadHostInspectConfig } from "./node/config-loader.ts";
import { type ExecPort, nodeExecPort } from "./node/exec.ts";
import { registerHostInspectTools } from "./node/server-tools.ts";

export const SERVER_NAME = "host-inspect-mcp";
export const SERVER_VERSION = "0.1.0";

export const DEFAULT_SKILLS_DIR = fileURLToPath(new URL("../skills", import.meta.url));
export const DEFAULT_ENTRY_PATH = fileURLToPath(new URL("../dist/index.js", import.meta.url));

const SERVER_INSTRUCTIONS =
  "Read-only, pull-on-demand host inspection across local, SSH, and WSL-interop targets: " +
  "configured targets, OS/CPU/RAM/disk/battery health, redacted active processes (never argv/env), " +
  "read-only Git workspace status (zero network fetches), and host hygiene summaries with zero idle overhead.";

export interface CreateHostInspectServerOptions {
  readonly config?: ResolvedHostInspectConfig | undefined;
  readonly configPath?: string | undefined;
  readonly fs?: ConfigFsPort | undefined;
  readonly env?: ConfigEnvPort | undefined;
  readonly exec?: ExecPort | undefined;
  readonly skillsDir?: string | undefined;
  readonly skillCatalog?: SkillCatalog | undefined;
  readonly enableSkillsExtension?: boolean | undefined;
  readonly log?: ((line: string) => void) | undefined;
}

export function createHostInspectServer(options: CreateHostInspectServerOptions = {}): McpServer {
  const exec = options.exec ?? nodeExecPort;
  const resolveConfig = async (): Promise<ResolvedHostInspectConfig> =>
    options.config ??
    (await loadHostInspectConfig({
      configPath: options.configPath,
      fs: options.fs,
      env: options.env,
    }));

  return createMcpServerWithSkills(
    {
      name: SERVER_NAME,
      version: SERVER_VERSION,
      instructions: SERVER_INSTRUCTIONS,
      defaultSkillsDir: DEFAULT_SKILLS_DIR,
    },
    options,
    (server) => {
      registerHostInspectTools(server, resolveConfig, exec);
    },
  );
}

export interface CreateHostInspectDescriptorOptions {
  readonly name?: string;
  readonly command?: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly requiresInteractiveApproval?: boolean;
  readonly emitsUserInteractionMeta?: boolean;
}

export function createHostInspectDescriptor(
  options: CreateHostInspectDescriptorOptions = {},
): ServerDescriptor {
  const isDefaultLaunch = options.command === undefined && options.args === undefined;
  const {
    requiresInteractiveApproval = isDefaultLaunch ? false : undefined,
    emitsUserInteractionMeta,
  } = options;

  return createStdioDescriptor({
    name: options.name ?? "host-inspect",
    command: options.command ?? process.execPath,
    args: options.args ?? [DEFAULT_ENTRY_PATH],
    ...(options.env === undefined ? {} : { env: options.env }),
    description:
      "Read-only, pull-on-demand host health, redacted process, Git workspace, and host hygiene inspection across local, SSH, and WSL-interop targets.",
    capabilities: {
      ...(requiresInteractiveApproval === undefined ? {} : { requiresInteractiveApproval }),
      ...(emitsUserInteractionMeta === undefined ? {} : { emitsUserInteractionMeta }),
      eagerContextWarning: true,
    },
  });
}

export {
  CONFIG_ENV_VAR,
  DEFAULT_SSH_COMMAND,
  DEFAULT_TIMEOUT_MS,
  type ResolvedHostInspectConfig,
  type TargetConfig,
} from "./core/config-types.ts";
export { loadHostInspectConfig, parseHostInspectConfig } from "./node/config-loader.ts";
