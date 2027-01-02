import type { Values } from "@melodic-software/tuning-values/value.ts";

/** Values that were saved under a name. */
export interface Preset {
  readonly name: string;
  readonly values: Values;
}
/** Where presets are kept. The panel does not know where that is. */
export interface PresetStore {
  /** Letters that fit in a name. */
  readonly longestName: number;
  list(subject: string): Promise<readonly Preset[]>;
  save(subject: string, preset: Preset): Promise<unknown>;
}
