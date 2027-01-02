import { execFileSync } from "node:child_process";

import { findWindows } from "../browsers/windows-host/launcher.ts";

interface Recorded {
  readonly id: number;
  readonly record: number;
  readonly at: string;
  readonly process: number;
  readonly program: string;
  readonly parent: number;
  readonly words: string | null;
  readonly place: string | null;
  readonly value: string | null;
  readonly access: string | null;
}
interface Started {
  readonly record: number;
  readonly process: number;
  readonly parent: number;
  readonly program: string;
  readonly words: string;
}
export type Writer = "ours" | "person" | "neither";
export interface Write {
  readonly writer: Writer;
  readonly place: string;
  readonly program: string;
  readonly words: string;
  readonly parent: string;
}

const runAudit = (given: readonly string[]): string =>
  execFileSync(
    findWindows().powershell,
    ["-NoProfile", "-File", `${import.meta.dirname}/audit.ps1`, ...given],
    { encoding: "utf8", maxBuffer: 1024 ** 3 },
  ).trim();

/** Who writes into a folder and a key of the registry, by the Security log of Windows. */
export function openAudit(folder: string, key: string) {
  const starts: Started[] = [];
  const ours = new Set<number>();
  let last = 0;
  let from = new Date().toISOString();
  runAudit(["-Mode", "start", "-Folder", folder, "-Key", key]);

  const startOf = (process: number, before: number): Started | undefined =>
    starts.findLast((one) => one.process === process && one.record < before);
  function writerOf(process: number, before: number): Writer {
    const start = startOf(process, before);
    if (
      (ours.has(process) && /\\node\.exe$/i.test(start?.program ?? "\\node.exe")) ||
      /user-data-dir="?[^"]*persistent-/i.test(start?.words ?? "")
    ) {
      return "ours";
    }
    if (!start) {
      return "neither";
    }
    const above = writerOf(start.parent, start.record);
    return above === "neither" && /\\chrome\.exe$/i.test(start.program) ? "person" : above;
  }
  return {
    isOurs: (process: number): void => void ours.add(process),
    read(): Write[] {
      const next = new Date().toISOString();
      const found = JSON.parse(runAudit(["-Mode", "read", "-From", from]) || "[]") as Recorded[];
      const fresh = found.filter(({ record }) => record > last);
      last = fresh.at(-1)?.record ?? last;
      from = new Date(Date.parse(next) - 5000).toISOString();
      for (const { id, words, ...start } of fresh) {
        if (id === 4688) {
          starts.push({ ...start, words: words ?? "" });
        }
      }
      return fresh.flatMap(({ id, process, record, program, place, value }) => {
        if (id === 4688) {
          return [];
        }
        const start = startOf(process, record);
        const parent = start && startOf(start.parent, start.record);
        return [
          {
            writer: writerOf(process, record),
            place: [place, value].filter(Boolean).join(" | "),
            program,
            words: (start?.words ?? "").slice(0, 300),
            parent: parent?.program ?? "",
          },
        ];
      });
    },
  };
}
