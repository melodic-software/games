import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

import { OpenError, parsePrivateKey } from "../core/envelope.ts";
import type { KeyLoadRequest, KeyStorePort, LoadedPrivateKey } from "../core/ports.ts";

function xdgKeyPath(env: NodeJS.ProcessEnv, relativePath: string): string {
  const configBase = env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config");
  return join(configBase, relativePath);
}

export function createKeyLoader(env: NodeJS.ProcessEnv = process.env): KeyStorePort {
  const loadPrivateKey = async (request: KeyLoadRequest): Promise<LoadedPrivateKey> => {
    const { policy } = request;

    if (request.keyFile) {
      const target = resolve(request.keyFile);
      const rawText = await readFile(target, "utf8");
      return { source: `file:${target}`, bundle: await parsePrivateKey(rawText) };
    }

    const inlineEnv = env[policy.defaultKeyEnvVar]?.trim();
    if (inlineEnv) {
      return {
        source: `env:${policy.defaultKeyEnvVar}`,
        bundle: await parsePrivateKey(inlineEnv),
      };
    }

    const pathEnv = env[policy.defaultKeyPathEnvVar]?.trim();
    if (pathEnv) {
      const target = resolve(pathEnv);
      const rawText = await readFile(target, "utf8");
      return {
        source: `env-file:${policy.defaultKeyPathEnvVar}`,
        bundle: await parsePrivateKey(rawText),
      };
    }

    const xdgCandidate = xdgKeyPath(env, policy.xdgKeyRelativePath);
    if (existsSync(xdgCandidate)) {
      const rawText = await readFile(xdgCandidate, "utf8");
      return { source: `xdg:${xdgCandidate}`, bundle: await parsePrivateKey(rawText) };
    }

    throw new OpenError(
      `no-key: no private key found. Pass --key-file <path>, set ${policy.defaultKeyEnvVar}, set ${policy.defaultKeyPathEnvVar}, or place a key at XDG config "${policy.xdgKeyRelativePath}".`,
    );
  };

  return { loadPrivateKey };
}
