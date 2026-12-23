export interface Problem {
  readonly where: string;
  readonly what: string;
  readonly fix: string;
}

export class Report {
  readonly problems: Problem[] = [];
  /** Why something was not checked, and where. */
  readonly gaps = new Map<string, string[]>();

  refuse(where: string, what: string, fix: string): void {
    this.problems.push({ where, what, fix });
  }

  cannotCheck(where: string, why: string): void {
    this.gaps.set(why, [...(this.gaps.get(why) ?? []), where]);
  }

  print(): void {
    const problems = this.problems.map(
      ({ where, what, fix }) => `\n${where}\n  ${what.replace(/\.+$/, "")}.\n  Fix: ${fix}.\n`,
    );
    process.stdout.write(problems.join(""));
    if (this.gaps.size > 0) {
      const gaps = [...this.gaps].map(([why, places]) => `  ${why}.\n    ${places.join(", ")}\n`);
      process.stdout.write(`\nNOT CHECKED\n${gaps.join("")}`);
    }
  }
}
