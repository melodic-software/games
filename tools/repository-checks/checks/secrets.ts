import { howToTakeOutOfHistory, notPushed, placeInHistory } from "../outgoing-commits.ts";
import type { Report } from "../report.ts";
import type { Repository } from "../repository.ts";
import { runAsync } from "../run.ts";

interface Finding {
  readonly File: string;
  readonly StartLine: number;
  readonly RuleID: string;
  readonly Commit: string;
}

const foundSomething = 3;

type Scanned = Pick<Repository, "root" | "files" | "outgoing">;

export async function checkSecrets(
  { root, files, outgoing }: Scanned,
  report: Report,
): Promise<void> {
  const inFiles = await scan(root, ["dir", "."], report);
  if (!inFiles) {
    return;
  }
  const present = inFiles.filter(({ File }) => files.includes(File));
  for (const { File, StartLine, RuleID } of present) {
    report.refuse(
      `${File}:${StartLine}`,
      `holds what looks like a secret (${RuleID})`,
      "Take it out. If it was ever pushed, make a new one, because the old one is public for good",
    );
  }
  const commits = `--log-opts=${notPushed(outgoing).join(" ")}`;
  const inCommits = outgoing.tips.length > 0 ? await scan(root, ["git", ".", commits], report) : [];
  for (const { File, RuleID, Commit } of inCommits ?? []) {
    if (!present.some((finding) => finding.File === File && finding.RuleID === RuleID)) {
      report.refuse(
        placeInHistory(File, Commit),
        `held what looks like a secret (${RuleID}). Deleting it later does not take it out of the history`,
        howToTakeOutOfHistory,
      );
    }
  }
}

/** Not installed, failed, and found nothing are three different answers. */
async function scan(root: string, what: string[], report: Report): Promise<Finding[] | undefined> {
  const words = [
    "--no-banner",
    "--no-color",
    "--redact",
    "--log-level=error",
    "--report-format=json",
  ];
  const { status, output, errors, isMissing } = await runAsync(
    "gitleaks",
    [...what, ...words, "--report-path=-", `--exit-code=${foundSomething}`],
    { cwd: root },
  );
  if (isMissing) {
    report.cannotCheck(
      "Every file",
      "Whether a secret is in here. gitleaks is not on this computer. Run Checks looks in a pull request, but by then it is public",
    );
    return undefined;
  }
  if (status !== 0 && status !== foundSomething) {
    report.refuse(
      "Secrets",
      `could not be looked for, because gitleaks failed: ${errors.trim().split("\n").at(-1)}`,
      "Correct what it names, often its own settings file",
    );
    return undefined;
  }
  return status === 0 ? [] : JSON.parse(output);
}
