import { appendFileSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const keptDays = 30;
const dayMilliseconds = 24 * 60 * 60 * 1000;
const lengthOfDate = "2026-12-28".length;
const onlyOwner = { folder: 0o700, file: 0o600 };

/** The switch of https://opentelemetry.io/docs/specs/otel/configuration/sdk-environment-variables/. */
export const isRecording = (): boolean => process.env.OTEL_SDK_DISABLED?.toLowerCase() !== "true";

export const recordsFolder = (): string =>
  join(process.env.XDG_STATE_HOME || join(homedir(), ".local/state"), "toolbox/calls");

const nameOfDay = (time: number): string =>
  `${new Date(time).toISOString().slice(0, lengthOfDate)}.jsonl`;

/** Adds one line to the file of today. The first line of a day also deletes the files that are too old. */
export function addRecord(line: string, now = Date.now()): void {
  const folder = recordsFolder();
  const today = join(folder, nameOfDay(now));
  if (!existsSync(today)) {
    mkdirSync(folder, { recursive: true, mode: onlyOwner.folder });
    const oldest = nameOfDay(now - keptDays * dayMilliseconds);
    for (const name of readdirSync(folder).filter((file) => file < oldest)) {
      rmSync(join(folder, name), { force: true });
    }
  }
  appendFileSync(today, `${line}\n`, { mode: onlyOwner.file });
}
