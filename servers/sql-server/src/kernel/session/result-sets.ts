export interface ResultSetView {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly unknown[])[];
  readonly truncated: boolean;
}

const NO_ROWS: Readonly<ResultSetView> = Object.freeze({
  columns: [],
  rows: [],
  truncated: false,
});

export const toObjects = ({
  columns,
  rows,
}: Pick<ResultSetView, "columns" | "rows">): Record<string, unknown>[] =>
  rows.map((row) => Object.fromEntries(columns.map((column, i) => [column, row[i]])));

export const padSets = <T extends ResultSetView>(
  sets: readonly (T | undefined)[],
  count: number,
): (T | Readonly<ResultSetView>)[] => Array.from({ length: count }, (_, i) => sets[i] ?? NO_ROWS);

export const anyTruncated = (sets: readonly Pick<ResultSetView, "truncated">[]): boolean =>
  sets.some((set) => set.truncated);

export const displayName = (schema: string | undefined, name: string): string =>
  schema === undefined ? name : `${schema}.${name}`;

export const notVisible = (message: string): Error & { outcome: "server-error" } =>
  Object.assign(new Error(message), { outcome: "server-error" as const });
