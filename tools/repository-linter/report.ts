export interface Problem {
  readonly where: string;
  readonly what: string;
  readonly fix: string;
}

export class Report {
  readonly problems: Problem[] = [];
  /** Why something was not checked, and where. */
  readonly gaps = new Map<string, string[]>();
  readonly #hide: (text: string) => string;

  /** Reports end up in pull requests, so nothing is kept before `hide` took out what is private. */
  constructor(hide = (text: string): string => text) {
    this.#hide = hide;
  }

  refuse(where: string, what: string, fix: string): void {
    this.problems.push({ where: this.#hide(where), what: this.#hide(what), fix: this.#hide(fix) });
  }

  cannotCheck(where: string, why: string): void {
    const reason = this.#hide(why);
    this.gaps.set(reason, [...(this.gaps.get(reason) ?? []), this.#hide(where)]);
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
