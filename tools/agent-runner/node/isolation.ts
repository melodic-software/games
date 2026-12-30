import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { HarnessDescriptor } from "../core/ports.ts";

export interface MaterializedIsolation {
  readonly envOverlay: Readonly<Record<string, string>>;
  readonly cleanup: () => Promise<void>;
}

export interface NeutralTempDir {
  readonly dir: string;
  readonly cleanup: () => Promise<void>;
}

export async function createNeutralTempDir(
  prefix = "agent-runner-probe-",
): Promise<NeutralTempDir> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  await chmod(dir, 0o700);
  return {
    dir,
    cleanup: async () => {
      await rm(dir, { recursive: true, force: true });
    },
  };
}

export async function materializeIsolationSettings(
  descriptor: HarnessDescriptor,
): Promise<MaterializedIsolation> {
  const iso = descriptor.isolationSettingsFile;
  if (iso === undefined) {
    return { envOverlay: {}, cleanup: async () => {} };
  }
  const temp = await createNeutralTempDir("agent-runner-iso-");
  const filePath = join(temp.dir, "settings.json");
  try {
    await writeFile(filePath, `${JSON.stringify(iso.content, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });
  } catch (error) {
    await temp.cleanup();
    throw error;
  }
  return {
    envOverlay: { [iso.envVar]: filePath },
    cleanup: temp.cleanup,
  };
}
