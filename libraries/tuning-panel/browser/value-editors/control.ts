import type { Setting } from "@melodic-software/tuning-values/value.ts";

/** What stands between the name of a value and the key that puts it back. */
export interface Control {
  readonly nodes: readonly HTMLElement[];
  /** What stands or opens under the row. */
  readonly under?: readonly HTMLElement[];
  show(
    now: Setting,
    other: { readonly letter: string; readonly setting: Setting } | undefined,
  ): void;
  /** Folds what it had opened. Says whether there was anything to fold. */
  fold?(): boolean;
}
